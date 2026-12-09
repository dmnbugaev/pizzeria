import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, type User } from '@prisma/client';
import { hash, verify } from 'argon2';
import type { AuthCredentials, AuthUser, RegisterInput } from '@anime-pizza/contracts';
import { PrismaService, type PrismaTransactionClient } from '../../infrastructure/prisma/prisma.service.js';
import { DomainError } from '../../common/domain-error.js';
import type { Environment } from '../../config/environment.js';

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: AuthUser;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly dummyHash = hash('dummy-password-for-constant-time-login');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async register(input: RegisterInput): Promise<AuthResult> {
    const [firstName, ...lastNameParts] = input.name.trim().split(/\s+/);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash: await hash(input.password),
          firstName: firstName ?? input.name,
          lastName: lastNameParts.join(' ') || '—',
          phone: input.phone,
          role: 'CUSTOMER',
          customerProfile: { create: {} },
        },
      });
      return this.issue(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('RESOURCE_CONFLICT', 'Аккаунт с этим email уже существует.');
      }
      throw error;
    }
  }

  async login(input: AuthCredentials): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const valid = await verify(user?.passwordHash ?? (await this.dummyHash), input.password);
    if (!valid || !user?.isActive) {
      this.logger.warn('Authentication failed', { reason: 'invalid_credentials' });
      throw new UnauthorizedException('Неверный email или пароль.');
    }
    return this.issue(user);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash: this.hashRefreshToken(refreshToken) },
      include: { user: true },
    });
    if (!session) throw new UnauthorizedException('Сессия недействительна. Войдите снова.');
    if (session.revokedAt) {
      this.logger.warn('Refresh token reuse detected; session family revoked', { familyId: session.familyId });
      await this.revokeFamily(session.familyId);
      throw new UnauthorizedException('Сессия была отозвана. Войдите снова.');
    }
    if (session.expiresAt <= new Date() || !session.user.isActive) {
      await this.prisma.refreshSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Сессия истекла. Войдите снова.');
    }

    const secret = randomBytes(48).toString('base64url');
    const nextId = randomUUID();
    const nextToken = `${nextId}.${secret}`;
    const rotated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.refreshSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date(), lastUsedAt: new Date(), replacedById: nextId },
      });
      if (result.count !== 1) {
        await this.revokeFamily(session.familyId, transaction);
        throw new UnauthorizedException('Сессия была использована повторно. Войдите снова.');
      }
      await this.createSession(transaction, session.userId, nextId, session.familyId, nextToken);
      return session.user;
    });
    return this.issueTokens(rotated, nextToken);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.refreshSession.updateMany({
      where: { tokenHash: this.hashRefreshToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });
  }

  private async issue(user: User, familyId = randomUUID()): Promise<AuthResult> {
    const id = randomUUID();
    const refreshToken = `${id}.${randomBytes(48).toString('base64url')}`;
    await this.createSession(this.prisma, user.id, id, familyId, refreshToken);
    return this.issueTokens(user, refreshToken);
  }

  private async issueTokens(user: User, refreshToken: string): Promise<AuthResult> {
    const accessToken = await this.jwt.signAsync(
      { jti: randomUUID() },
      { subject: user.id, expiresIn: '15m', secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }) },
    );
    return { accessToken, refreshToken, expiresIn: 900, user: this.mapUser(user) };
  }

  private async createSession(
    client: PrismaService | PrismaTransactionClient,
    userId: string,
    id: string,
    familyId: string,
    token: string,
  ): Promise<void> {
    await client.refreshSession.create({
      data: {
        id, userId, familyId, tokenHash: this.hashRefreshToken(token),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
  }

  private async revokeFamily(
    familyId: string,
    client: PrismaService | PrismaTransactionClient = this.prisma,
  ): Promise<void> {
    await client.refreshSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private hashRefreshToken(token: string): string {
    const secret = this.config.get('JWT_REFRESH_SECRET', { infer: true });
    return createHmac('sha256', secret).update(token).digest('hex');
  }

  private mapUser(user: User): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: `${user.firstName} ${user.lastName}`.trim(),
      role: user.role,
    };
  }
}

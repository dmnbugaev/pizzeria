import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '@anime-pizza/contracts';
import type { Request } from 'express';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { Environment } from '../../config/environment.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('Необходимо войти в аккаунт.');
    try {
      const claims = await this.jwt.verifyAsync<{ sub?: string }>(token, {
        secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      });
      if (!claims.sub) throw new UnauthorizedException('Недействительный токен.');
      const user = await this.prisma.user.findFirst({ where: { id: claims.sub, isActive: true } });
      if (!user) throw new UnauthorizedException('Сессия недействительна.');
      request.user = {
        id: user.id,
        email: user.email,
        name: `${user.firstName} ${user.lastName}`.trim(),
        role: user.role,
      };
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Сессия истекла. Войдите снова.');
    }
  }
}

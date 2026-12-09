import {
  Body, Controller, Get, Headers, HttpCode, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthCredentialsSchema, RegisterSchema, type AuthCredentials, type AuthUser, type RegisterInput } from '@anime-pizza/contracts';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { DomainError } from '../../common/domain-error.js';
import type { Environment } from '../../config/environment.js';
import { AuthService, type AuthResult } from './auth.service.js';
import { CurrentUser } from './auth.decorators.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

const REFRESH_COOKIE = 'anime_pizza_refresh';

@ApiTags('Аутентификация')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  @Post('register')
  async register(
    @Body(new ZodSchemaPipe(RegisterSchema)) input: RegisterInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Omit<AuthResult, 'refreshToken'>> {
    return this.respond(await this.auth.register(input), response);
  }

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOkResponse({ description: 'Вход выполнен.' })
  @ApiUnauthorizedResponse({ description: 'Неверные учётные данные.' })
  async login(
    @Body(new ZodSchemaPipe(AuthCredentialsSchema)) input: AuthCredentials,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Omit<AuthResult, 'refreshToken'>> {
    return this.respond(await this.auth.login(input), response);
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async refresh(
    @Req() request: Request,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Omit<AuthResult, 'refreshToken'>> {
    this.checkOrigin(origin);
    const token = (request.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
    if (!token) throw new DomainError('UNAUTHORIZED');
    return this.respond(await this.auth.refresh(token), response);
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: Request,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ success: true }> {
    this.checkOrigin(origin);
    const token = (request.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
    await this.auth.logout(token);
    response.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { success: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private respond(result: AuthResult, response: Response): Omit<AuthResult, 'refreshToken'> {
    response.cookie(REFRESH_COOKIE, result.refreshToken, {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return { accessToken: result.accessToken, expiresIn: result.expiresIn, user: result.user };
  }

  private checkOrigin(origin: string | undefined): void {
    if (origin !== this.config.get('WEB_ORIGIN', { infer: true })) {
      throw new DomainError('ACCESS_DENIED', 'Не удалось подтвердить источник запроса.');
    }
  }
}

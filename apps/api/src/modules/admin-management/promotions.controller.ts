import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  createPromotionSchema,
  updatePromotionSchema,
  uuidParamSchema,
  type CreatePromotionInput,
  type UpdatePromotionInput,
} from './admin-management.schemas.js';
import { PromotionsService } from './promotions.service.js';

@ApiTags('Администрирование промоакций')
@ApiBearerAuth()
@Controller('admin-management/promotions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  list() {
    return this.promotions.list();
  }

  @Post()
  create(@Body(new ZodSchemaPipe(createPromotionSchema)) input: CreatePromotionInput) {
    return this.promotions.create(input);
  }

  @Patch(':id')
  update(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updatePromotionSchema)) input: UpdatePromotionInput,
  ) {
    return this.promotions.update(id, input);
  }

  /** Мягкое отключение вместо удаления. */
  @Delete(':id')
  deactivate(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.promotions.deactivate(id);
  }
}

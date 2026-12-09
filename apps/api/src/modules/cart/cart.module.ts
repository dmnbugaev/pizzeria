import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CartController } from './cart.controller.js';
import { CartService } from './cart.service.js';

@Module({ imports: [CatalogModule, AuthModule], controllers: [CartController], providers: [CartService], exports: [CartService] })
export class CartModule {}

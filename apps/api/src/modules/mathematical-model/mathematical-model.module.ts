import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { MathematicalModelController } from './mathematical-model.controller.js';
import { MathModelDashboardController } from './math-model-dashboard.controller.js';
import { MathematicalModelService } from './mathematical-model.service.js';

@Module({ imports: [CatalogModule], controllers: [MathematicalModelController, MathModelDashboardController], providers: [MathematicalModelService], exports: [MathematicalModelService] })
export class MathematicalModelModule {}

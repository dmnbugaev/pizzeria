import { ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

@Injectable()
export class ZodSchemaPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, any, any>) {}
  transform(value: unknown, _metadata: ArgumentMetadata): T {
    return this.schema.parse(value);
  }
}

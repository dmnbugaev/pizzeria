import { ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import { ZodType } from 'zod';

export type SchemaMetatype = { schema?: ZodType };

@Injectable()
export class ZodValidationPipe implements PipeTransform<unknown, unknown> {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    const metatype = metadata.metatype as SchemaMetatype | undefined;
    if (!metatype?.schema) {
      return value;
    }
    return metatype.schema.parse(value);
  }
}

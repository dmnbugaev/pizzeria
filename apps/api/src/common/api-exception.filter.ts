import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';
import { ZodError } from 'zod';
import { DomainError } from './domain-error.js';
import { RequestWithId } from './request-context.middleware.js';

const statusByDomainCode: Record<string, number> = {
  INVALID_CONTACT_DATA: HttpStatus.BAD_REQUEST,
  PRODUCT_UNAVAILABLE: HttpStatus.CONFLICT,
  INVALID_PRODUCT_CONFIGURATION: HttpStatus.BAD_REQUEST,
  DELIVERY_ZONE_UNAVAILABLE: HttpStatus.UNPROCESSABLE_ENTITY,
  CART_PRICE_CHANGED: HttpStatus.CONFLICT,
  INVALID_ORDER_TRANSITION: HttpStatus.CONFLICT,
  PAYMENT_FAILED: HttpStatus.UNPROCESSABLE_ENTITY,
  REFUND_ALREADY_PROCESSED: HttpStatus.CONFLICT,
  ACCESS_DENIED: HttpStatus.FORBIDDEN,
  RESOURCE_CONFLICT: HttpStatus.CONFLICT,
  VALIDATION_FAILED: HttpStatus.BAD_REQUEST,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<RequestWithId>();
    const requestId = request.requestId ?? 'unknown';

    if (exception instanceof DomainError) {
      response.status(statusByDomainCode[exception.code] ?? HttpStatus.BAD_REQUEST).json({
        code: exception.code,
        message: exception.message,
        requestId,
        ...(exception.details ? { details: exception.details } : {}),
      });
      return;
    }

    if (exception instanceof Error && exception.name === 'PaymentError') {
      response.status(HttpStatus.UNPROCESSABLE_ENTITY).json({
        code: 'PAYMENT_FAILED', message: exception.message, requestId,
      });
      return;
    }

    if (exception instanceof Error && exception.name === 'OrderDomainError') {
      const code = 'code' in exception ? String(exception.code) : 'INVALID_TRANSITION';
      const forbidden = code === 'ACTION_FORBIDDEN';
      response.status(forbidden ? HttpStatus.FORBIDDEN : HttpStatus.CONFLICT).json({
        code: forbidden ? 'ACCESS_DENIED' : 'INVALID_ORDER_TRANSITION',
        message: forbidden ? 'У вас нет доступа к этой операции.' : 'Это действие недоступно в текущем состоянии заказа.',
        requestId,
      });
      return;
    }

    if (exception instanceof ZodError) {
      const details: Record<string, string[]> = {};
      for (const issue of exception.issues) {
        const path = issue.path.join('.') || 'request';
        details[path] = [...(details[path] ?? []), 'Некорректное значение поля.'];
      }
      response.status(HttpStatus.BAD_REQUEST).json({
        code: 'VALIDATION_FAILED',
        message: 'Проверьте правильность введённых данных.',
        requestId,
        details,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === HttpStatus.UNAUTHORIZED || status === HttpStatus.FORBIDDEN) {
        this.logger.warn('Request denied', { requestId, status });
      }
      response.status(status).json({
        code: status === HttpStatus.UNAUTHORIZED ? 'UNAUTHORIZED' : status === HttpStatus.FORBIDDEN ? 'ACCESS_DENIED' : 'HTTP_ERROR',
        message: exception.message || 'Не удалось выполнить запрос.',
        requestId,
      });
      return;
    }

    this.logger.error('Unhandled request error', exception instanceof Error ? exception.stack : String(exception));
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: 'INTERNAL_ERROR',
      message: 'Произошла внутренняя ошибка. Попробуйте повторить запрос позже.',
      requestId,
    });
  }
}

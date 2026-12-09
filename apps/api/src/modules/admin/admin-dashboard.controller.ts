import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

@ApiTags('Административная панель')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminDashboardController {
  constructor(private readonly prisma: PrismaService) {}
  @Get('dashboard') async dashboard() {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const weekAgo = new Date(today.getTime() - 6 * 86_400_000);
    const [ordersToday, revenueToday, activeOrders, average, byStatus, payments] = await Promise.all([
      this.prisma.order.count({ where: { placedAt: { gte: today } } }),
      this.prisma.payment.aggregate({ where: { status: 'PAID', paidAt: { gte: today } }, _sum: { amount: true } }),
      this.prisma.order.count({ where: { status: { notIn: ['COMPLETED', 'CANCELLED', 'REJECTED'] } } }),
      this.prisma.order.aggregate({ where: { payment: { status: 'PAID' } }, _avg: { total: true } }),
      this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: weekAgo } }, select: { amount: true, paidAt: true } }),
    ]);
    const revenueByDay = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekAgo.getTime() + index * 86_400_000);
      const key = date.toISOString().slice(0, 10);
      const totalMinor = payments.filter((payment) => payment.paidAt?.toISOString().slice(0, 10) === key).reduce((sum, payment) => sum + payment.amount, 0);
      return { date: key, totalMinor };
    });
    return {
      ordersToday,
      revenueToday: { amountMinor: revenueToday._sum.amount ?? 0, currency: 'RUB' },
      activeOrders,
      averageCheck: { amountMinor: Math.round(average._avg.total ?? 0), currency: 'RUB' },
      ordersByStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      revenueByDay,
    };
  }
}

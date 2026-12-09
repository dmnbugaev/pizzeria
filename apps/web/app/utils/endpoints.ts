/**
 * Централизованная карта эндпоинтов API.
 * Все пути относительно runtimeConfig.public.apiBase (…/api).
 */
export const endpoints = {
  auth: {
    register: '/auth/register',
    login: '/auth/login',
    refresh: '/auth/refresh',
    logout: '/auth/logout',
    me: '/auth/me',
  },
  menu: {
    categories: '/categories',
    products: '/products',
    product: (id: string) => `/products/${id}`,
    productPrice: (id: string) => `/products/${id}/price`,
  },
  cart: {
    root: '/cart',
    items: '/cart/items',
    item: (itemId: string) => `/cart/items/${itemId}`,
  },
  checkout: {
    quote: '/checkout/quote',
    confirm: '/checkout/confirm',
  },
  orders: {
    root: '/orders',
    order: (id: string) => `/orders/${id}`,
    cancel: (id: string) => `/orders/${id}/cancel`,
    repeat: (id: string) => `/orders/${id}/repeat`,
    events: (id: string) => `/orders/${id}/events`,
  },
  notifications: {
    stream: '/events',
    markRead: (id: string) => `/notifications/${id}/read`,
  },
  kitchen: {
    queue: '/kitchen/queue',
    transition: (orderId: string) => `/kitchen/orders/${orderId}/transition`,
  },
  delivery: {
    assigned: '/delivery/assigned',
    transition: (orderId: string) => `/delivery/orders/${orderId}/transition`,
  },
  processes: {
    list: '/processes',
    xml: (id: string) => `/processes/${id}/xml`,
    events: '/processes/events',
  },
  mathModel: {
    calculate: '/math-model/calculate',
  },
  admin: {
    dashboard: '/admin/dashboard',
    orders: '/admin/orders',
    catalog: '/admin-management/catalog/products',
    ingredients: '/admin-management/catalog/ingredients',
    couriers: '/admin-management/logistics/couriers',
    resources: '/admin-management/logistics/kitchen-resources',
    payments: '/admin/analytics/revenue',
    model: '/admin/model',
    architecture: '/admin/architecture',
  },
} as const;

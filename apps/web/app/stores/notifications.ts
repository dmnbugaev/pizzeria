import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { NotificationItem } from '~/types/api';
import { endpoints } from '~/utils/endpoints';
import { useApi } from '~/composables/useApi';

export const useNotificationsStore = defineStore('notifications', () => {
  const items = ref<NotificationItem[]>([]);
  const unreadCount = computed(() => items.value.filter((n) => n.readAt === null).length);

  function push(notification: NotificationItem): void {
    if (items.value.some((n) => n.id === notification.id)) return;
    items.value = [notification, ...items.value].slice(0, 50);
  }

  async function markRead(id: string): Promise<void> {
    const api = useApi();
    await api.post(endpoints.notifications.markRead(id));
    const found = items.value.find((n) => n.id === id);
    if (found) found.readAt = new Date().toISOString();
  }

  function clearAll(): void {
    items.value = [];
  }

  return { items, unreadCount, push, markRead, clearAll };
});

/**
 * Политеский анонсер для скринридеров (aria-live="polite").
 * Дублирующиеся сообщения принудительно перезаписываются,
 * чтобы изменение всегда озвучивалось.
 */
export function useLiveAnnouncer() {
  const message = useState<string>('announcer-message', () => '');

  function announce(text: string) {
    // Сброс перед установкой гарантирует повторное озвучивание того же текста.
    message.value = '';
    requestAnimationFrame(() => {
      message.value = text;
    });
  }

  return { message, announce };
}

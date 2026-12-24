import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { localDate } from '../domain/model';

const read = () =>
  [
    localDate(),
    new Date().getTimezoneOffset(),
    // Two zones can agree today and still differ for an event in winter.
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ].join(' ');

/** Changes at midnight, after a flight to another time zone, and with daylight saving time. */
export function useDeviceDay(): string {
  const [day, setDay] = useState(read);
  useEffect(() => {
    const update = () => setDay(read());
    const timer = setInterval(update, 30_000);
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') update();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  return day;
}

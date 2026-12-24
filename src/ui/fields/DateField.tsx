import { Field } from '../components';
import { useI18n } from '../language';
import type { DateFieldProps } from './types';

/** Typed on iOS and Android. The Web version opens the picker of the device. */
export function DateField({ kind = 'date', ...field }: DateFieldProps) {
  const { tr } = useI18n();
  const example = {
    date: tr('common.dateFormat'),
    'datetime-local': tr('common.dateTimeFormat'),
    time: tr('common.timeFormat'),
  }[kind];
  return <Field {...field} placeholder={example} />;
}

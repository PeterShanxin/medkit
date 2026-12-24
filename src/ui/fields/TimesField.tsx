import { useState } from 'react';
import { View } from 'react-native';
import { Plus, Trash2 } from 'lucide-react-native';
import { Button, Copy } from '../components';
import { useI18n } from '../language';
import { DateField } from './DateField';

/** The times of a plan, such as 08:00 and 20:00. */
export function TimesField({
  times,
  onChange,
}: {
  times: string[];
  onChange(times: string[]): void;
}) {
  const { tr } = useI18n();
  // A field keeps what a person types, so it has to stay with its own time.
  const [keys, setKeys] = useState(() => times.map((_, index) => index));
  return (
    <View style={{ gap: 12 }}>
      {times.map((time, index) => (
        <View key={keys[index]} style={{ gap: 4 }}>
          <DateField
            label={tr('forms.timeNumber', { number: index + 1 })}
            kind="time"
            value={time}
            onChange={(value) =>
              onChange(times.map((item, i) => (i === index ? value : item)))
            }
          />
          {times.length > 1 && (
            <Button
              label={tr('forms.removeTime', { number: index + 1 })}
              icon={Trash2}
              kind="quiet"
              small
              onPress={() => {
                setKeys(keys.filter((_, i) => i !== index));
                onChange(times.filter((_, i) => i !== index));
              }}
            />
          )}
        </View>
      ))}
      <Button
        label={tr('forms.addTime')}
        icon={Plus}
        kind="quiet"
        onPress={() => {
          setKeys([...keys, Math.max(...keys) + 1]);
          onChange([...times, '']);
        }}
      />
      <Copy size={12} muted>
        {tr('forms.timesHint')}
      </Copy>
    </View>
  );
}

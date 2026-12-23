import { router } from 'expo-router';
import { Button, Empty } from '../src/ui/components';
import { useI18n } from '../src/ui/language';
export default function NotFound() {
  const { tr } = useI18n();
  return (
    <Empty
      title={tr('shell.notFound')}
      detail={tr('shell.notFoundDetail')}
      action={
        <Button
          label={tr('shell.backToToday')}
          onPress={() => router.replace('/')}
        />
      }
    />
  );
}

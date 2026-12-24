import { Pressable } from '../interaction';
import { useState } from 'react';
import { router } from 'expo-router';
import { TextInput, View } from 'react-native';
import {
  ArrowUpRight,
  Droplets,
  Pill,
  Plus,
  Search,
} from 'lucide-react-native';
import {
  expiringSoon,
  medicineStock,
  searchMedicines,
} from '../../application/queries';
import { localDate } from '../../domain/model';
import { Button, Copy, Empty } from '../components';
import { MedicineForm } from '../forms/MedicineForm';
import { useI18n } from '../language';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { fontStyle, useTheme } from '../theme';

type Filter =
  'all' | 'available' | 'expiresSoon' | 'lowStock' | 'expired' | 'archived';

export function CabinetScreen() {
  const { state } = useRecords();
  const t = useTheme();
  const { tr, quantity, date } = useI18n();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  if (!state) return null;
  const soon = expiringSoon(state).map((batch) => batch.medicineId);
  const medicines = searchMedicines(state, query, filter === 'archived').filter(
    (medicine) => {
      const stock = medicineStock(state, medicine.id);
      if (filter === 'archived') return medicine.archived;
      if (medicine.archived) return false;
      if (filter === 'available') return stock.available > 0;
      if (filter === 'expiresSoon') return soon.includes(medicine.id);
      if (filter === 'expired') return stock.expired > 0;
      if (filter === 'lowStock')
        return state.batches.some(
          (batch) =>
            batch.medicineId === medicine.id &&
            !batch.discarded &&
            batch.quantity <= batch.lowStockAt,
        );
      return true;
    },
  );
  if (filter === 'expiresSoon')
    medicines.sort((a, b) => soon.indexOf(a.id) - soon.indexOf(b.id));
  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: tr('cabinet.all') },
    { id: 'available', label: tr('cabinet.available') },
    { id: 'expiresSoon', label: tr('common.expiresSoon') },
    { id: 'lowStock', label: tr('common.lowStock') },
    { id: 'expired', label: tr('common.expired') },
    { id: 'archived', label: tr('common.archived') },
  ];
  const columns = t.width >= 1450 ? 3 : t.width >= 700 ? 2 : 1;
  return (
    <>
      <PageHeading
        title={tr('cabinet.title')}
        description={tr('cabinet.count', {
          medicines: state.medicines.filter((item) => !item.archived).length,
          batches: state.batches.filter((item) => !item.discarded).length,
        })}
      >
        <Button
          label={tr('common.addMedicine')}
          icon={Plus}
          onPress={() => setAdding(true)}
        />
      </PageHeading>
      <View
        style={{
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
          backgroundColor: t.surface,
          borderRadius: 13,
          paddingHorizontal: 18,
          marginBottom: 20,
        }}
      >
        <Search size={19} color={t.muted} />
        <TextInput
          accessibilityLabel={tr('cabinet.search')}
          placeholder={tr('cabinet.searchPlaceholder')}
          placeholderTextColor={t.muted}
          value={query}
          onChangeText={setQuery}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 54,
            ...fontStyle('regular'),
            fontSize: 16 * t.scale,
            color: t.ink,
          }}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 26,
        }}
      >
        {filters.map(({ id, label }) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === id }}
            onPress={() => setFilter(id)}
            style={{
              paddingHorizontal: 17,
              minHeight: 44,
              borderRadius: 22,
              justifyContent: 'center',
              backgroundColor: filter === id ? t.accent : 'transparent',
            }}
          >
            <Copy
              size={13}
              weight={filter === id ? 'medium' : 'regular'}
              style={{ color: filter === id ? t.onAccent : t.muted }}
            >
              {label}
            </Copy>
          </Pressable>
        ))}
      </View>
      {medicines.length ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            marginHorizontal: -9,
          }}
        >
          {medicines.map((medicine) => {
            const stock = medicineStock(state, medicine.id);
            const lowStock = state.batches.some(
              (batch) =>
                batch.medicineId === medicine.id &&
                !batch.discarded &&
                batch.quantity <= batch.lowStockAt,
            );
            const ingredient = medicine.ingredients[0];
            const expiries = state.batches
              .filter(
                (batch) =>
                  batch.medicineId === medicine.id &&
                  !batch.discarded &&
                  batch.quantity > 0 &&
                  batch.expiresOn,
              )
              .map((batch) => batch.expiresOn!)
              .sort();
            const partExpired =
              stock.expired > 0 && stock.expired < stock.total;
            // The date of the medicine that is still good, if there is some.
            const nextExpiry =
              expiries.find((expiry) => expiry >= localDate()) ??
              (partExpired ? undefined : expiries[0]);
            const Icon = ['mL', 'drop'].includes(medicine.unit)
              ? Droplets
              : Pill;
            return (
              <View
                key={medicine.id}
                style={{ width: `${100 / columns}%`, padding: 9 }}
              >
                <Pressable
                  accessibilityRole="button"
                  aria-describedby={`stock-${medicine.id}`}
                  accessibilityLabel={tr('cabinet.open', {
                    medicine: medicine.name,
                  })}
                  onPress={() =>
                    router.push({
                      pathname: '/medicine/[id]',
                      params: { id: medicine.id },
                    })
                  }
                  style={({ hovered, pressed }) => ({
                    backgroundColor: hovered ? t.soft : t.surface,
                    borderRadius: 20,
                    padding: 25,
                    minHeight: 255,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      marginBottom: 24,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: t.soft,
                        width: 45,
                        height: 45,
                        borderRadius: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Icon size={25} color={t.accent} strokeWidth={1.25} />
                    </View>
                    <ArrowUpRight size={17} color={t.muted} />
                  </View>
                  <Copy
                    size={21}
                    weight="medium"
                    style={{ letterSpacing: -0.5 }}
                  >
                    {medicine.name}
                  </Copy>
                  <Copy muted size={12} style={{ marginTop: 5 }}>
                    {[
                      ingredient
                        ? tr('cabinet.strength', {
                            amount: ingredient.amount ?? '?',
                            unit: ingredient.unit,
                            per: quantity(ingredient.per, medicine.unit),
                          })
                        : tr('common.ingredientsNotRecorded'),
                      ...(medicine.ingredients.length > 1
                        ? [
                            tr('cabinet.ingredientCount', {
                              count: medicine.ingredients.length,
                            }),
                          ]
                        : []),
                      medicine.form,
                    ].join(' · ')}
                  </Copy>
                  <View
                    id={`stock-${medicine.id}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      marginTop: 28,
                    }}
                  >
                    <View style={{ flexShrink: 1 }}>
                      <Copy size={14} weight="medium">
                        {quantity(stock.total, medicine.unit)}
                      </Copy>
                      {partExpired && (
                        <Copy size={13} style={{ color: t.danger }}>
                          {tr('cabinet.partExpired', {
                            amount: quantity(stock.expired, medicine.unit),
                          })}
                        </Copy>
                      )}
                      {nextExpiry && (
                        <Copy size={13} muted>
                          {tr('cabinet.expiresOn', { date: date(nextExpiry) })}
                        </Copy>
                      )}
                    </View>
                    <Copy
                      size={12}
                      style={{
                        color: medicine.archived
                          ? t.muted
                          : stock.expired
                            ? t.danger
                            : lowStock || soon.includes(medicine.id)
                              ? t.warning
                              : t.muted,
                      }}
                    >
                      {medicine.archived
                        ? tr('common.archived')
                        : stock.expired
                          ? tr('cabinet.expiredStock')
                          : stock.unknownExpiry
                            ? tr('cabinet.checkExpiry')
                            : stock.total === 0
                              ? tr('cabinet.outOfStock')
                              : soon.includes(medicine.id)
                                ? tr('common.expiresSoon')
                                : lowStock
                                  ? tr('common.lowStock')
                                  : tr('common.inCabinet')}
                    </Copy>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : (
        <Empty
          title={
            query || filter !== 'all'
              ? tr('cabinet.noMatches')
              : tr('cabinet.empty')
          }
          detail={
            query || filter !== 'all'
              ? tr('cabinet.noMatchesDetail')
              : tr('cabinet.emptyDetail')
          }
          action={
            <Button
              label={tr('common.addMedicine')}
              icon={Plus}
              onPress={() => setAdding(true)}
            />
          }
        />
      )}
      {adding && <MedicineForm onClose={() => setAdding(false)} />}
    </>
  );
}

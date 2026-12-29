import type { ListItemLocation } from '@locastar/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { tileColor } from '@/components/redesign/place-tile';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

/** Within this many points of the top or bottom of the screen, a drag scrolls the page. */
const EDGE = 90;
/** The space between rows, as in the mockup; the drag needs it to know where each row sits. */
const ROW_GAP = 8;

type Handlers = {
  start: (id: string, absoluteY: number) => void;
  move: (absoluteY: number) => void;
  end: () => void;
};

/*
 * The places while you edit your list (mockup: ListEdit, "Places"): small rows,
 * no photos, so a list of 20 fits on a couple of screens. Drag a place by the
 * six dots, or write a new number in its box.
 *
 * Built on react-native-gesture-handler, which every binary has shipped with
 * (see zoomable-image.tsx) — so this is safe over the air. The page must use
 * the gesture handler's own ScrollView: an active pan then cancels the page's
 * scroll instead of the two fighting over the finger.
 *
 * As in the mockup, the row does not follow the finger. The order changes as
 * the finger crosses the middle half of another row, and the dragged row is
 * ringed in white.
 */
export function ListOrderEditor({
  rows,
  removing,
  onMove,
  onToggleRemove,
  draft,
  onDraft,
  onCommitDraft,
  scrollBy,
  onDragChange,
}: {
  /** Every place in the order being edited, the ones marked for removal included. */
  rows: ListItemLocation[];
  removing: Set<string>;
  /** Puts a place at this 0-based position among the places that stay. */
  onMove: (locationId: string, to: number) => void;
  onToggleRemove: (locationId: string) => void;
  /** A number being typed, kept by the screen so Done can still apply it. */
  draft: { id: string; text: string } | null;
  onDraft: (draft: { id: string; text: string } | null) => void;
  onCommitDraft: () => void;
  /** Scrolls the page by up to dy points and returns how far it actually went. */
  scrollBy: (dy: number) => number;
  onDragChange: (dragging: boolean) => void;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const kept = rows.map((r) => r.locationId).filter((id) => !removing.has(id));
  const [dragId, setDragId] = useState<string | null>(null);
  // Each row's height. Where a row sits is worked out from the order and these,
  // not taken from its layout event: on the web a row that only moves gets no
  // layout event, and on a phone the events trail the move by a frame, so a
  // fast finger was tested against rows that were no longer there and the
  // place bounced back.
  const heights = useRef(new Map<string, number>());
  const container = useRef<ComponentRef<typeof View>>(null);
  // `top` is where the rows start on screen; it arrives a moment after the
  // finger goes down. `released`: the finger let go before it did.
  type Drag = { id: string; top: number; scrolled: number; lastY: number; released: boolean };
  const drag = useRef<Drag | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // What the gesture callbacks need from the latest render. They are made once
  // (below) and read it from here, so a drag in progress always sees the
  // current order even though every move re-renders the rows.
  const all = rows.map((r) => r.locationId);
  const edges = { topEdge: insets.top + EDGE, bottomEdge: windowHeight - insets.bottom - EDGE };
  const latest = useRef({ all, kept, onMove, scrollBy, onDragChange, ...edges });
  useLayoutEffect(() => {
    latest.current = { all, kept, onMove, scrollBy, onDragChange, ...edges };
  });

  const [handlers] = useState<Handlers>(() => {
    /**
     * Moves the dragged place when the finger is over the middle half of
     * another row, as the mockup does. Asking twice before the screen has
     * redrawn is harmless: the move names a final position, not a step.
     */
    const evaluate = () => {
      const d = drag.current;
      if (!d || Number.isNaN(d.top)) return;
      const at = d.lastY - d.top + d.scrolled;
      const { all: order, kept: stay } = latest.current;
      let y = 0;
      for (const id of order) {
        const h = heights.current.get(id) ?? 68;
        if (id !== d.id && stay.includes(id) && at > y + h * 0.25 && at < y + h * 0.75) {
          latest.current.onMove(d.id, stay.indexOf(id));
          return;
        }
        y += h + ROW_GAP;
      }
    };
    const finish = (d: Drag) => {
      if (drag.current !== d) return;
      drag.current = null;
      setDragId(null);
      latest.current.onDragChange(false);
    };
    const stopTimer = () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
    return {
      start: (id, absoluteY) => {
        const d: Drag = { id, top: Number.NaN, scrolled: 0, lastY: absoluteY, released: false };
        drag.current = d;
        setDragId(id);
        latest.current.onDragChange(true);
        container.current?.measureInWindow((_x: number, y: number) => {
          if (drag.current !== d) return;
          d.top = y;
          evaluate();
          if (d.released) finish(d);
        });
        stopTimer();
        // Near the top or bottom edge, scroll so a place can go further than one screen.
        timer.current = setInterval(() => {
          const cur = drag.current;
          if (!cur) return;
          const { topEdge, bottomEdge } = latest.current;
          let v = 0;
          if (cur.lastY < topEdge) v = -Math.ceil((topEdge - cur.lastY) / 8);
          else if (cur.lastY > bottomEdge) v = Math.ceil((cur.lastY - bottomEdge) / 8);
          if (v !== 0) {
            cur.scrolled += latest.current.scrollBy(v);
            evaluate();
          }
        }, 16);
      },
      move: (absoluteY) => {
        if (!drag.current) return;
        drag.current.lastY = absoluteY;
        evaluate();
      },
      end: () => {
        stopTimer();
        const d = drag.current;
        if (!d) return;
        if (Number.isNaN(d.top)) d.released = true;
        else finish(d);
      },
    };
  });

  // Leaving the screen mid-drag must not leave the edge-scroll timer running.
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: palette.text }]}>{t('redesign.places')}</Text>
        <Text style={[styles.help, { color: palette.textMuted }]}>{t('redesign.dragOrNumber')}</Text>
      </View>
      <View ref={container} style={styles.rows}>
        {rows.map((item) => {
          const off = removing.has(item.locationId);
          const at = kept.indexOf(item.locationId);
          return (
            <OrderRow
              key={item.locationId}
              item={item}
              off={off}
              number={at + 1}
              last={kept.length}
              ringed={dragId === item.locationId}
              value={draft?.id === item.locationId ? draft.text : off ? '' : String(at + 1)}
              handlers={handlers}
              onType={(text) => !off && onDraft({ id: item.locationId, text: text.replace(/[^0-9]/g, '') })}
              onCommit={onCommitDraft}
              onStep={(dir) => !off && onMove(item.locationId, Math.max(0, at + dir))}
              onToggle={() => onToggleRemove(item.locationId)}
              onLayout={(h) => heights.current.set(item.locationId, h)}
            />
          );
        })}
      </View>
    </View>
  );
}

function OrderRow({
  item,
  off,
  number,
  last,
  ringed,
  value,
  handlers,
  onType,
  onCommit,
  onStep,
  onToggle,
  onLayout,
}: {
  item: ListItemLocation;
  off: boolean;
  number: number;
  last: number;
  ringed: boolean;
  value: string;
  handlers: Handlers;
  onType: (text: string) => void;
  onCommit: () => void;
  onStep: (dir: -1 | 1) => void;
  onToggle: () => void;
  onLayout: (height: number) => void;
}) {
  const { t } = useTranslation();
  // minDistance 0: the pan takes the finger on its first move, before the
  // page's scroll can, so dragging the dots never scrolls the list instead.
  const pan = usePanGesture({
    minDistance: 0,
    runOnJS: true,
    enabled: !off,
    onActivate: (e) => handlers.start(item.locationId, e.absoluteY),
    onUpdate: (e) => handlers.move(e.absoluteY),
    onFinalize: () => handlers.end(),
  });

  return (
    <View
      onLayout={(e) => onLayout(e.nativeEvent.layout.height)}
      style={[
        styles.row,
        { backgroundColor: tileColor(item.categorySlug ?? 'default'), borderColor: ringed ? '#FFFFFF' : 'transparent', opacity: off ? 0.45 : 1 },
      ]}>
      <GestureDetector gesture={pan}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('redesign.moveName', { name: item.name })}
          accessibilityValue={off ? undefined : { text: t('redesign.placeNumber', { n: number }) }}
          // Swipe up or down with a screen reader moves the place one step.
          accessibilityActions={
            off
              ? []
              : [
                  ...(number > 1 ? [{ name: 'decrement', label: t('redesign.moveUp') }] : []),
                  ...(number < last ? [{ name: 'increment', label: t('redesign.moveDown') }] : []),
                ]
          }
          onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'decrement' ? -1 : 1)}
          style={styles.handle}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="#FFFFFF">
            <Circle cx={9} cy={6} r={1.7} />
            <Circle cx={15} cy={6} r={1.7} />
            <Circle cx={9} cy={12} r={1.7} />
            <Circle cx={15} cy={12} r={1.7} />
            <Circle cx={9} cy={18} r={1.7} />
            <Circle cx={15} cy={18} r={1.7} />
          </Svg>
        </View>
      </GestureDetector>
      <TextInput
        value={value}
        editable={!off}
        onChangeText={onType}
        onSubmitEditing={onCommit}
        onBlur={onCommit}
        keyboardType="number-pad"
        returnKeyType="done"
        maxLength={3}
        selectTextOnFocus
        accessibilityLabel={t('redesign.numberFor', { name: item.name })}
        style={styles.number}
      />
      <View style={styles.text}>
        <Text style={styles.name}>{item.name}</Text>
        {item.city ? <Text style={styles.city}>{item.city}</Text> : null}
      </View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={off ? t('redesign.undoRemoving', { name: item.name }) : t('redesign.removeFromList', { name: item.name })}
        style={styles.pillHit}>
        <View style={styles.pill}>
          <Text style={styles.pillText}>{off ? t('redesign.undo') : t('common.remove')}</Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 4 },
  head: { gap: 2 },
  title: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold, letterSpacing: -0.18 },
  help: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  rows: { marginTop: 12, gap: ROW_GAP },
  row: {
    minHeight: 68,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 2,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  handle: { width: 36, height: 48, alignItems: 'center', justifyContent: 'center' },
  number: {
    width: 44,
    height: 44,
    padding: 0,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    color: '#111114',
    fontSize: 17,
    fontFamily: Fonts.bold,
    textAlign: 'center',
  },
  text: { flex: 1, minWidth: 0, paddingLeft: 4, gap: 1 },
  name: { color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontFamily: Fonts.bold },
  city: { color: 'rgba(255,255,255,0.86)', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  pillHit: { height: 44, justifyContent: 'center' },
  pill: { height: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  pillText: { color: '#111114', fontSize: 14, fontFamily: Fonts.semibold },
});

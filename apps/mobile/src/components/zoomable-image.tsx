import { type ImageLoadEventData } from 'expo-image';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Image } from '@/components/media-image';

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
/** Below this the photo counts as not zoomed, and snaps back to fit. */
const ZOOMED_THRESHOLD = 1.02;

/**
 * How far the picture may slide at a given scale before its edge leaves the
 * page edge. `displayed` is the size the picture fills at scale 1 — narrower
 * than the page when contentFit="contain" letterboxes it — so a wide photo on
 * a tall phone cannot be dragged off into the black bands.
 */
function limit(displayed: number, page: number, scale: number): number {
  'worklet';
  return Math.max(0, (displayed * scale - page) / 2);
}

function clamp(value: number, bound: number): number {
  'worklet';
  return Math.min(bound, Math.max(-bound, value));
}

/**
 * One photo in the full-screen viewer, with pinch, drag and double-tap zoom.
 *
 * Built on react-native-gesture-handler and Reanimated, both in package.json
 * since the first scaffold and so present in every binary ever shipped — which
 * is what makes this safe to send over the air. A library that brought its
 * own native code would not be.
 *
 * The viewer pages sideways with a ScrollView, and both want a one-finger
 * drag. The pan here only claims the finger while zoomed in (manual
 * activation, decided on the first move); otherwise it fails at once and the
 * swipe reaches the pager. The parent also stops paging while onZoomChange
 * says true, because on Android a pager that has started to move keeps the
 * gesture however the child votes.
 */
export function ZoomableImage({
  uri,
  pageWidth,
  pageHeight,
  aspectRatio,
  onZoomChange,
  onLoad,
}: {
  uri: string;
  pageWidth: number;
  pageHeight: number;
  /** width / height of the picture once known; until then the page's own. */
  aspectRatio?: number;
  onZoomChange?: (zoomed: boolean) => void;
  onLoad?: (event: ImageLoadEventData) => void;
}) {
  const ratio = aspectRatio && aspectRatio > 0 ? aspectRatio : pageWidth / Math.max(1, pageHeight);
  const fitsWidth = ratio >= pageWidth / Math.max(1, pageHeight);
  const displayedWidth = fitsWidth ? pageWidth : pageHeight * ratio;
  const displayedHeight = fitsWidth ? pageWidth / ratio : pageHeight;

  const scale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const focalX = useSharedValue(0);
  const focalY = useSharedValue(0);

  const report = (zoomed: boolean) => onZoomChange?.(zoomed);

  /** Animate to a scale and offset, held inside the edges for that scale. */
  const settle = (nextScale: number, x: number, y: number) => {
    'worklet';
    const zoomed = nextScale > ZOOMED_THRESHOLD;
    const s = zoomed ? nextScale : 1;
    scale.value = withTiming(s);
    translateX.value = withTiming(zoomed ? clamp(x, limit(displayedWidth, pageWidth, s)) : 0);
    translateY.value = withTiming(zoomed ? clamp(y, limit(displayedHeight, pageHeight, s)) : 0);
    runOnJS(report)(zoomed);
  };

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      startScale.value = scale.value;
      startX.value = translateX.value;
      startY.value = translateY.value;
      // Focal point relative to the page's centre, which is where the
      // transform's origin sits.
      focalX.value = e.focalX - pageWidth / 2;
      focalY.value = e.focalY - pageHeight / 2;
      runOnJS(report)(true);
    })
    .onUpdate((e) => {
      // A little give past both ends, so the limit is felt rather than hit.
      const next = Math.min(MAX_SCALE * 1.15, Math.max(0.85, startScale.value * e.scale));
      const grow = next / startScale.value;
      // Keep the point under the fingers under the fingers: the content point
      // at the starting focus moves with the scale, plus however far the two
      // fingers have travelled together since.
      const fx = e.focalX - pageWidth / 2;
      const fy = e.focalY - pageHeight / 2;
      translateX.value = fx - (focalX.value - startX.value) * grow;
      translateY.value = fy - (focalY.value - startY.value) * grow;
      scale.value = next;
    })
    .onEnd(() => {
      settle(Math.min(MAX_SCALE, scale.value), translateX.value, translateY.value);
    });

  const pan = Gesture.Pan()
    .maxPointers(1)
    .manualActivation(true)
    .onTouchesMove((_e, manager) => {
      if (scale.value > ZOOMED_THRESHOLD) manager.activate();
      else manager.fail();
    })
    .onStart(() => {
      startX.value = translateX.value;
      startY.value = translateY.value;
    })
    .onUpdate((e) => {
      translateX.value = clamp(startX.value + e.translationX, limit(displayedWidth, pageWidth, scale.value));
      translateY.value = clamp(startY.value + e.translationY, limit(displayedHeight, pageHeight, scale.value));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      if (scale.value > ZOOMED_THRESHOLD) {
        settle(1, 0, 0);
        return;
      }
      // Zoom in on the tapped spot: a point at f from the centre lands at
      // f·s + t, so t = −f·(s − 1) leaves it where the finger was.
      const fx = e.x - pageWidth / 2;
      const fy = e.y - pageHeight / 2;
      settle(DOUBLE_TAP_SCALE, -fx * (DOUBLE_TAP_SCALE - 1), -fy * (DOUBLE_TAP_SCALE - 1));
    });

  const gesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.fill, { width: pageWidth }]} collapsable={false}>
        <Animated.View style={[styles.fill, animatedStyle]}>
          <Image source={{ uri }} style={styles.fill} contentFit="contain" onLoad={onLoad} />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: {
    width: '100%',
    height: '100%',
  },
});

import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

/*
 * react-native-webview 14's props are an intersection of its iOS, Android and
 * Windows prop types, and under React Native 0.88's strict types (Expo SDK
 * 58) that intersection collapses to never, so TypeScript refuses every prop.
 * A typing problem in the library only: the component is unchanged at run
 * time. Re-typed once here, so the props below are still checked.
 */
const MapWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

import { APP_RELEASE } from '@/constants/release';
import { SUPPORT_EMAIL } from '@/constants/support';

/*
 * What OSM's tile servers see when this map loads tiles.
 *
 * Their usage policy asks for "a clear, unique User-Agent string that names
 * your app" and rules out library and browser defaults by name. A WebView
 * sends a stock Chrome or Safari string otherwise, which looks exactly like
 * a scraper from the server's side — and being indistinguishable from a
 * scraper is what gets an address blocked with no warning and no way to ask
 * why. The contact address is the part that lets them write instead.
 */
const TILE_USER_AGENT = `LocaStar/${APP_RELEASE} (+https://locastar.se; contact: ${SUPPORT_EMAIL})`;

export type MapCoords = { latitude: number; longitude: number };

/** Same point, allowing for float noise on the round trip through the WebView. */
function samePoint(a: MapCoords, b: MapCoords): boolean {
  return Math.abs(a.latitude - b.latitude) < 1e-9 && Math.abs(a.longitude - b.longitude) < 1e-9;
}

function buildMapHtml(lat: number, lng: number): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>html, body, #map { height: 100%; margin: 0; padding: 0; }</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: true }).setView([${lat}, ${lng}], 16);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);
  var marker = L.marker([${lat}, ${lng}], { draggable: true }).addTo(map);

  function sendPosition(latlng) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ latitude: latlng.lat, longitude: latlng.lng }));
  }

  marker.on('dragend', function (e) { sendPosition(e.target.getLatLng()); });
  map.on('click', function (e) {
    marker.setLatLng(e.latlng);
    sendPosition(e.latlng);
  });

  // Called from the app when the pin moves for a reason the map knows nothing
  // about — currently, geocoding a typed address. Deliberately silent: it does
  // not postMessage back, so moving the pin this way cannot loop.
  window.moveMarker = function (lat, lng) {
    var target = L.latLng(lat, lng);
    marker.setLatLng(target);
    map.setView(target, map.getZoom());
  };
</script>
</body>
</html>`;
}

/**
 * A draggable pin on an OpenStreetMap tile layer.
 *
 * The position is controlled: pass the coordinates in, and moving them moves
 * the marker. That matters because typing an address geocodes it, and until
 * the marker followed, the form could say one place while the pin sat in
 * another — which is how a playground in Eskilstuna ended up filed eighteen
 * metres from a gym in Norsborg.
 */
export function MapPinPicker({
  latitude,
  longitude,
  onChange,
  onTouchingChange,
}: {
  latitude: number;
  longitude: number;
  onChange: (coords: MapCoords) => void;
  /**
   * True while a finger is on the map, false once the last one lifts.
   *
   * The map always sits inside a scrolling form, and the form's ScrollView
   * claims any mostly-vertical drag before the WebView sees it — so panning
   * the map up or down scrolled the page instead, and a pinch that drifted
   * did the same. The screen turns its scrolling off for exactly as long as
   * this says true. Touch-start fires before the drag threshold, which is what
   * lets the switch land before the ScrollView has decided anything.
   */
  onTouchingChange?: (touching: boolean) => void;
}) {
  // The HTML is built once, from wherever the pin started. Rebuilding it on
  // every move would reload the whole map and fight the user's drag; later
  // moves are pushed in through window.moveMarker instead.
  // Lazy state rather than a ref. Both capture the opening position once and
  // never change, but a ref read during render is unsound in a way state is
  // not: React makes no promise about ref contents mid-render, and the
  // compiler is right to refuse it.
  const [seed] = useState({ latitude, longitude });
  const html = useMemo(() => buildMapHtml(seed.latitude, seed.longitude), [seed]);

  const webview = useRef<WebView>(null);
  const loaded = useRef(false);
  const pending = useRef<MapCoords | null>(null);
  // The last position the map itself reported. Pushing that straight back would
  // recentre the view under the finger that had just finished dragging.
  const fromMap = useRef<MapCoords | null>(null);

  const moveMarker = (coords: MapCoords) => {
    webview.current?.injectJavaScript(
      `window.moveMarker && window.moveMarker(${coords.latitude}, ${coords.longitude}); true;`
    );
  };

  useEffect(() => {
    const target = { latitude, longitude };
    if (fromMap.current && samePoint(fromMap.current, target)) return;
    // Geocoding can resolve before Leaflet has finished loading; hold the
    // position and apply it once the page is up.
    if (!loaded.current) {
      pending.current = target;
      return;
    }
    moveMarker(target);
  }, [latitude, longitude]);

  return (
    <View
      style={styles.container}
      onTouchStart={() => onTouchingChange?.(true)}
      // touches lists the fingers still down: lifting one finger of a pinch
      // must not hand the gesture back to the page mid-zoom.
      onTouchEnd={(e) => {
        if (e.nativeEvent.touches.length === 0) onTouchingChange?.(false);
      }}
      onTouchCancel={() => onTouchingChange?.(false)}>
      <MapWebView
        ref={webview}
        originWhitelist={['*']}
        source={{ html }}
        style={styles.webview}
        // Android: lets the WebView take part in nested scrolling instead of
        // the parent ScrollView intercepting every vertical move outright.
        nestedScrollEnabled
        // Android-only, ignored on iOS. Android's WebView defaults to
        // software-rendered compositing, which visibly lags behind a
        // pinch/pan on something as busy as a Leaflet map; "hardware" hands
        // that to the GPU, which is what iOS's WKWebView already does by
        // default — closing the gap the owner noticed between the two.
        // overScrollMode stops the edge-of-content bounce/glow from fighting
        // a pinch gesture that starts near the map's border.
        androidLayerType="hardware"
        overScrollMode="never"
        /*
         * The OSM tile usage policy requires "a clear, unique User-Agent
         * string that names your app" and explicitly rules out library or
         * browser defaults. A WebView otherwise sends a stock Chrome/Safari
         * string, which is indistinguishable from a scraper — the one thing
         * that gets an IP blocked without notice.
         *
         * Naming the app and a contact address is what the policy asks for
         * and what lets them mail us instead of blocking us.
         */
        userAgent={TILE_USER_AGENT}
        onLoadEnd={() => {
          loaded.current = true;
          if (pending.current) {
            moveMarker(pending.current);
            pending.current = null;
          }
        }}
        onMessage={(event: WebViewMessageEvent) => {
          try {
            const data = JSON.parse(event.nativeEvent.data);
            if (typeof data.latitude === 'number' && typeof data.longitude === 'number') {
              fromMap.current = { latitude: data.latitude, longitude: data.longitude };
              onChange(fromMap.current);
            }
          } catch {
            // ignore malformed messages from the page
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 220,
    borderRadius: 12,
    overflow: 'hidden',
  },
  webview: {
    flex: 1,
  },
});

# Why the icon fonts are copied here

`ionicons.ttf` and `material-community.ttf` are byte-for-byte copies of the
fonts inside `@expo/vector-icons`. `app.json` builds them into the Android
binary through the `expo-font` plugin, so Android has them from the first
frame and `@expo/vector-icons` never has to load them at runtime.

Loading them at runtime broke on 2026-12-22. The first SDK 58 test APK,
installed over the store app, drew **every** icon blank. That included the
stars, bookmark, heart, the photo viewer's X, the filter button, the `?` help
buttons, the Add and Profile icons and the weekday unfold arrow. Nothing
crashed and nothing was logged. This is expo/expo#54134:

- With pnpm, Android names an embedded asset after its full `node_modules/.pnpm/…`
  path, and that path contains the version of every package around it.
- The font's bytes are unchanged, but its resource name changes on nearly every
  dependency bump.
- expo-updates keeps the database row from the previous install, which still
  points at the old resource name. The new APK does not have that resource, so
  the font never loads.
- A fresh install works. An upgrade, which is what every user does, does not.

The family names are not a choice. They are the names `@expo/vector-icons`
asks for (`createIconSet(glyphMap, 'ionicons', …)` and `'material-community'`).
Android maps `assets/fonts/<name>.ttf` to the family `<name>`, and
`Font.isLoaded` reports those families as loaded.

**If you bump `@expo/vector-icons`, copy both files again from
`node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/`.**
An older copy would show the wrong glyph, or none, for any icon added since.

iOS is unchanged. It still loads the fonts at runtime, because iOS registers a
font under its PostScript name (`Ionicons`), not the lowercase family the
library asks for.

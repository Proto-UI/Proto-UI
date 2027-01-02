# Checked style controls: fixed renderer fixture

Product commit: 3945b4f0ca6903acd3cc1fa8446be37d8bd6a8f2

Test base: 7c5ee556a6e59ca0078fb94ddaa97277c3713ee8. The actual WC Previewer renderer and registry mount an audited generated counter fixture. The screenshot shows the checked font-mono choice after the browser compiler completed and published a data receipt. This is an isolated test fixture, not a deployed page.

![Checked style controls in Chromium](checked-controls.png)

The directed browser file passed both tests, including the same mounted node, public instance, focused component, authored initial prop and count, computed font, invalid/reset, and delayed retired manifest. No generated browser source was executed. To reproduce, run the project's existing browser suite for apps/www/test/checked-style-controls.browser.test.ts with PUI_CHECKED_STYLE_CONTROLS_EVIDENCE set to a local output PNG.

// The bokji theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in bokji.settings.json and the generated bokji.settings.ts;
// change them with `astryx experimental theme editor set bokji ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {bokjiSettings} from './bokji.settings';

export const bokjiTheme = defineTheme({
  extends: bokjiSettings,
  name: 'bokji',
});

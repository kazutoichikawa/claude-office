import { useSyncExternalStore } from 'react';

/** 設定ページと、もとの画面のアドレス。ただのリンクで行き来し、ブラウザの戻る・読み込み直しも効く */
export const SETTINGS_HREF = '#/settings';
export const HOME_HREF = '#/';

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** 設定ページを開いているか */
export const useSettingsOpen = (): boolean => useSyncExternalStore(subscribe, () => window.location.hash === SETTINGS_HREF);

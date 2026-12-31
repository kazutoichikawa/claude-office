import { HOME_HREF } from '@/app/page';
import { useFocusOnMount } from '@/components/dialogs/parts';
import { JiraSettings } from '@/components/settings/JiraSettings';
import { ShortcutSettings } from '@/components/settings/ShortcutSettings';
import { TextSizeSettings } from '@/components/settings/TextSizeSettings';
import { Toast } from '@/components/Toast';

/** 設定ページ。オフィスの上に全面で重ねる（オフィスは動いたまま残すので、戻ると元のところから続く） */
export function SettingsPage() {
  const backRef = useFocusOnMount<HTMLAnchorElement>();
  return (
    <main className="setpage" aria-labelledby="set-title">
      <div className="setin">
        <header className="sethead">
          <a ref={backRef} className="dbtn" href={HOME_HREF}>
            ← 戻る
          </a>
          <h1 id="set-title">設定</h1>
        </header>
        <TextSizeSettings />
        <ShortcutSettings />
        <JiraSettings />
      </div>
      <Toast />
    </main>
  );
}

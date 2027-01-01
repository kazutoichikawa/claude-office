import { Fragment, useEffect, useRef, useState } from 'react';
import { pauseShortcuts, saveShortcuts, sendShortcuts, shellKind, useShortcuts } from '@/app/shortcuts';
import { ErrorLine } from '@/components/dialogs/parts';
import { DEFAULT_SHORTCUTS, modNames, sameShortcut, SHORTCUT_ACTIONS, SHORTCUT_LABEL, shortcutError, shortcutText, toShortcut, type ShortcutAction } from '@/domain/shortcuts';

/** 「control + ]」のように、キーを1つずつ囲んで出す */
function Keys({ names }: { names: string[] }) {
  return names.map((n, i) => (
    <Fragment key={n}>
      {i ? ' + ' : null}
      <kbd>{n}</kbd>
    </Fragment>
  ));
}

/** 設定ページの「ショートカットキー」。キーのボタンを押し、新しいキーを押すと変わる */
export function ShortcutSettings() {
  const { keys, taken } = useShortcuts();
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [error, setError] = useState<{ action: ShortcutAction; text: string } | null>(null);
  const shell = shellKind();
  const latest = useRef(keys);
  latest.current = keys;

  useEffect(() => {
    if (!recording) return;
    pauseShortcuts();
    let saved = false;
    const stop = () => setRecording(null);
    // ほかの受け付け（タブの切り替えなど）より先に受け、そちらには渡さない
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') return stop();
      const next = toShortcut(e);
      if (!next) return; // 修飾キーだけ。続きを待つ
      const text = shortcutError(recording, next, latest.current);
      if (text) return setError({ action: recording, text });
      setError(null);
      saved = true;
      saveShortcuts({ [recording]: next });
      stop();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', stop);
      if (!saved) void sendShortcuts(); // 止めたキーを戻す
    };
  }, [recording]);

  const reset = (action: ShortcutAction) => {
    const text = shortcutError(action, DEFAULT_SHORTCUTS[action], keys);
    setError(text ? { action, text } : null);
    if (!text) saveShortcuts({ [action]: DEFAULT_SHORTCUTS[action] });
  };
  const changed = (action: ShortcutAction) => !sameShortcut(keys[action], DEFAULT_SHORTCUTS[action]);
  // 開く・閉じるは、Mac アプリだけ
  const shown = SHORTCUT_ACTIONS.filter((a) => a !== 'office' || shell === 'app');

  return (
    <section className="setcard" aria-labelledby="set-keys">
      <h2 id="set-keys">ショートカットキー</h2>
      <p className="dnote">
        キーを押すと変えられます。「一覧で選ぶ」は、control などを押したまま選び、離すと開きます。
        {shell === 'app' ? 'ほかのアプリを使っているときも効きます。オフィスを閉じていれば、開いてから動きます。' : null}
        {shell === 'old' ? 'ほかのアプリを使っているときのキーと、オフィスを開く・閉じるキーは、Claude Office を終了して開き直すと変えられます。' : null}
      </p>
      <ul className="setkeys">
        {shown.map((action) => {
          const on = recording === action;
          return (
            <li key={action}>
              <span className="setkeyname">{SHORTCUT_LABEL[action]}</span>
              {changed(action) && !on ? (
                <button type="button" className="setreset" aria-label={`「${SHORTCUT_LABEL[action]}」を元のキーに戻す`} title={`${shortcutText(DEFAULT_SHORTCUTS[action])} に戻す`} onClick={() => reset(action)}>
                  元に戻す
                </button>
              ) : null}
              <button
                type="button"
                className={on ? 'dbtn setkey on' : 'dbtn setkey'}
                aria-label={on ? '新しいキーを押してください。Esc でやめる' : `「${SHORTCUT_LABEL[action]}」のキーを変える（いまは ${shortcutText(keys[action])}）`}
                onClick={() => {
                  setError(null);
                  setRecording(on ? null : action);
                }}
              >
                {on ? '新しいキーを押す（Esc でやめる）' : <Keys names={[...modNames(keys[action]), keys[action].key]} />}
              </button>
              {error?.action === action ? <ErrorLine error={error.text} /> : null}
              {!on && taken.includes(action) ? <p className="setwarn">ほかのアプリか macOS が使っているため、効かないことがあります。別のキーをおすすめします。</p> : null}
            </li>
          );
        })}
      </ul>
      {shown.some(changed) ? (
        <div className="dfoot">
          <button
            type="button"
            className="dbtn"
            onClick={() => {
              setError(null);
              saveShortcuts(DEFAULT_SHORTCUTS);
            }}
          >
            すべて元に戻す
          </button>
        </div>
      ) : null}
    </section>
  );
}

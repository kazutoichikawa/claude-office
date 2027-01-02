import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ZoneLayout } from '@/game/world/officeLayout';
import type { Session } from '@/domain/types';
import type { DialogState } from '@/app/store';
import type { Result } from '@/app/actions';
import { useUntilClosed } from '@/components/dialogs/Modal';

/** メニューに出す Claude（画面のアバター）の情報 */
export interface AgentInfo {
  id: string;
  name: string;
  /** 部署。null は未配属（通路を歩いている） */
  zoneId: string | null;
  session?: Session;
}

/** 各画面に渡す共通の操作 */
export interface Nav {
  /** ダイアログを閉じる */
  close(): void;
  /** 別の画面へ（戻る・次へ） */
  go(dialog: DialogState): void;
}

/** 画面が出たとき（と、エラーで出し直すとき）に入力欄などへフォーカスする */
export function useFocusOnMount<T extends HTMLElement>(select = false) {
  const ref = useRef<T>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 最初に出たときだけフォーカスする
  useEffect(() => {
    const el = ref.current;
    el?.focus();
    if (select && el instanceof HTMLInputElement) el.select();
    // 最初に出たときだけ
  }, []);
  return ref;
}

export function DialogHeader({ zone, title, onClose, titleId = 'dlg-title' }: { zone?: ZoneLayout; title: string; onClose: () => void; titleId?: string }) {
  const style = { '--zc': zone ? zone.dept.color : 'var(--acc)' } as CSSProperties;
  return (
    <div className="dhead" style={style}>
      <h2 className="dtitle" id={titleId}>
        {zone ? <i className="zcode">{zone.code}</i> : null}
        {title}
      </h2>
      <button type="button" className="dclose" aria-label="閉じる" onClick={onClose}>
        ✕
      </button>
    </div>
  );
}

export function ErrorLine({ error }: { error?: string }) {
  return (
    <p className="derr" role="alert">
      {error ?? ''}
    </p>
  );
}

/** 確認の画面（戻る・削除する）。okLabel・busyLabel で「削除」以外の言い方にできる。okDisabled のあいだは進めない */
export function ConfirmFooter(props: { backLabel: string; okLabel?: string; busyLabel?: string; okDisabled?: boolean; onBack: () => void; onOk: () => Promise<Result>; onError: (error: string) => void; onDone: () => void }) {
  const untilClosed = useUntilClosed();
  const [busy, setBusy] = useState(false);
  const backRef = useFocusOnMount<HTMLButtonElement>();
  const ok = async () => {
    setBusy(true);
    const res = await untilClosed(props.onOk());
    if (!res) return;
    setBusy(false);
    if (res.ok) return props.onDone();
    props.onError(res.error);
    // 無効にしていたボタンが戻ってから
    requestAnimationFrame(() => backRef.current?.focus());
  };
  return (
    <div className="dfoot">
      <button ref={backRef} type="button" className="dbtn" disabled={busy} onClick={props.onBack}>
        {props.backLabel}
      </button>
      <button type="button" className="dbtn danger" disabled={busy || props.okDisabled} onClick={() => void ok()}>
        {busy ? (props.busyLabel ?? '削除しています…') : (props.okLabel ?? '削除する')}
      </button>
    </div>
  );
}

/** 入力欄1つのフォームの状態（エラー・保存中）と、エラー時に入力欄へ戻すフォーカス */
export function useFieldForm(select = false) {
  const inputRef = useFocusOnMount<HTMLInputElement>(select);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** エラーを出し、入力欄にフォーカスを戻す（selectAll なら全選択） */
  const fail = (msg: string, selectAll = select) => {
    setBusy(false);
    setError(msg);
    // 無効にしていた入力欄が戻ってから
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      if (selectAll) el?.select();
    });
  };
  return { inputRef, error, setError, busy, setBusy, fail };
}

/** 名前を変えるフォーム（部署・Claude） */
export function RenameForm(o: {
  nav: Nav;
  zone?: ZoneLayout;
  title: string;
  fieldName: string;
  name: string;
  max: number;
  validate: (value: string) => { ok: true; name: string } | { ok: false; error: string };
  submit: (name: string) => Promise<Result>;
}) {
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState(o.name);
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(true);

  const onSubmit = async () => {
    const check = o.validate(value);
    if (!check.ok) return fail(check.error);
    if (check.name === o.name) return o.nav.close();
    setBusy(true);
    const res = await untilClosed(o.submit(check.name));
    if (!res) return;
    if (res.ok) return o.nav.close();
    fail(res.error);
  };

  return (
    <>
      <DialogHeader zone={o.zone} title={o.title} onClose={o.nav.close} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <label className="dfield">
          <span className="dfieldname">{o.fieldName}</span>
          <input
            ref={inputRef}
            className="dinput"
            type="text"
            maxLength={o.max}
            autoComplete="off"
            value={value}
            disabled={busy}
            aria-invalid={error ? 'true' : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
          />
        </label>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={o.nav.close}>
            キャンセル
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : '変更する'}
          </button>
        </div>
      </form>
    </>
  );
}

export interface UrlFormProps {
  nav: Nav;
  zone?: ZoneLayout;
  title: string;
  lead: string;
  fieldName: string;
  onBack: () => void;
  /** 戻るボタンの文言（省略時は「← 戻る」） */
  backLabel?: string;
  /** 保存するボタンの文言（省略時は「紐づける」） */
  okLabel?: string;
  submit: (url: string) => Promise<Result>;
  /** 保存に成功したあと（省略時は閉じる） */
  done?: () => void;
  /** 「クリップボードから貼る」ボタンを出す */
  clipboard?: boolean;
  /** モーダルの見出しの ID */
  titleId?: string;
  /** 入力欄の下に足すもの */
  afterField?: ReactNode;
}

/** URL を貼って紐づけるフォーム */
export function UrlForm(o: UrlFormProps) {
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState('');
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const canPaste = o.clipboard && !!navigator.clipboard?.readText;

  const onSubmit = async () => {
    setBusy(true);
    const res = await untilClosed(o.submit(value));
    if (!res) return;
    if (!res.ok) return fail(res.error, true);
    if (o.done) o.done();
    else o.nav.close();
  };
  // クリップボードの URL を入れる（読めなければ、手で貼ってもらう）
  const paste = async () => {
    try {
      setValue((await navigator.clipboard.readText()).trim());
      setError('');
      inputRef.current?.focus();
    } catch {
      setError('クリップボードを読めませんでした。入力欄に貼り付けてください');
    }
  };

  return (
    <>
      <DialogHeader zone={o.zone} title={o.title} onClose={o.nav.close} titleId={o.titleId} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <p className="dlead">{o.lead}</p>
        <label className="dfield">
          <span className="dfieldname">{o.fieldName}</span>
          <input
            ref={inputRef}
            className="dinput"
            type="url"
            placeholder="https://claude.ai/…"
            autoComplete="off"
            spellCheck={false}
            value={value}
            disabled={busy}
            aria-invalid={error ? 'true' : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
          />
          {canPaste ? (
            <button type="button" className="dbtn dpaste" onClick={() => void paste()}>
              📋 クリップボードから貼る
            </button>
          ) : null}
        </label>
        {o.afterField}
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={o.onBack}>
            {o.backLabel ?? '← 戻る'}
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : (o.okLabel ?? '紐づける')}
          </button>
        </div>
      </form>
    </>
  );
}

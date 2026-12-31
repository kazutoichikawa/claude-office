import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';

interface ModalValue {
  /**
   * 保存を待つ。待つあいだにダイアログが閉じられたら null（保存はそのまま進み、結果はトーストで知らせる）。
   * 閉じるたびに増える番号を見て、待つ前と変わっていたら閉じられたとみなす
   */
  untilClosed<T>(p: Promise<T>): Promise<T | null>;
}

const ModalContext = createContext<ModalValue | null>(null);

/** Modal の中の画面から、保存を待つあいだに閉じられたかを知る */
export function useUntilClosed(): ModalValue['untilClosed'] {
  const v = useContext(ModalContext);
  if (!v) throw new Error('useUntilClosed は Modal か UntilClosedScope の中で使います');
  return v.untilClosed;
}

/** ページの中で、モーダルと同じ画面の部品（保存を待つフォームなど）を使うときに囲む。ページを離れたら「閉じた」とみなす */
export function UntilClosedScope({ children }: { children: ReactNode }) {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const value = useMemo<ModalValue>(
    () => ({
      untilClosed: async (p) => {
        const res = await p;
        return gone.current ? null : res;
      },
    }),
    [],
  );
  return <ModalContext.Provider value={value}>{children}</ModalContext.Provider>;
}

export interface ModalProps {
  open: boolean;
  labelledBy: string;
  className: string;
  /** 背景のクリック・Esc（ネイティブの close）で閉じるとき */
  onClose: () => void;
  /** 閉じたあとにフォーカスを戻す先（閉じた時点で探す） */
  returnFocus: () => HTMLElement | null;
  children?: ReactNode;
}

/**
 * <dialog> の土台。open が true になったら showModal、false になったら close。
 * 背景（::backdrop）のクリックと Esc は onClose で知らせ、閉じたら returnFocus() にフォーカスを戻す。
 */
export function Modal({ open, labelledBy, className, onClose, returnFocus, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  /** 閉じるたびに増える番号 */
  const closedCount = useRef(0);
  /** showModal してから、まだ閉じた後の処理をしていない */
  const shown = useRef(false);
  const onCloseRef = useRef(onClose);
  const returnFocusRef = useRef(returnFocus);
  onCloseRef.current = onClose;
  returnFocusRef.current = returnFocus;

  /** 閉じた後の処理（番号を進め、フォーカスを戻す）。close の呼び出しと close イベントの両方から来るので1回だけ */
  const afterClose = useCallback(() => {
    if (!shown.current) return;
    shown.current = false;
    closedCount.current++;
    returnFocusRef.current()?.focus();
  }, []);

  // 中の画面のフォーカス（useEffect）より先に開く
  useLayoutEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) dlg.showModal();
      shown.current = true;
    } else {
      if (dlg.open) dlg.close();
      afterClose();
    }
  }, [open, afterClose]);

  // ネイティブの close（Esc など）。open=false で自分から閉じたとき（afterClose 済み）は知らせない：
  // close イベントは後から届くので、その間に別のダイアログが開いていたら、それを閉じてしまう
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    const onNativeClose = () => {
      // 遅れて届いた close イベント：その間に開き直していたら何もしない
      if (dlg.open) return;
      const byUser = shown.current;
      afterClose();
      if (byUser) onCloseRef.current();
    };
    dlg.addEventListener('close', onNativeClose);
    return () => {
      dlg.removeEventListener('close', onNativeClose);
      if (dlg.open) dlg.close();
    };
  }, [afterClose]);

  const value = useMemo<ModalValue>(
    () => ({
      untilClosed: async (p) => {
        const at = closedCount.current;
        const res = await p;
        return closedCount.current === at ? res : null;
      },
    }),
    [],
  );

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 背景（::backdrop）のクリックで閉じるため。キーボードでは <dialog> が Esc で閉じる
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={labelledBy}
      // 背景（::backdrop）のクリックで閉じる
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <ModalContext.Provider value={value}>
        <div className="dbody">{children}</div>
      </ModalContext.Provider>
    </dialog>
  );
}

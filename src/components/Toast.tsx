import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/app/AppContext';

/** 画面の下に短く出す知らせ。出す前からあった知らせは、もう一度出さない */
export function Toast() {
  const { toast } = useApp().state;
  const [shown, setShown] = useState(false);
  const before = useRef(toast?.id);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 新しいトースト（id）が来たときだけ出し直す
  useEffect(() => {
    if (!toast || toast.id === before.current) return;
    setShown(true);
    const t = window.setTimeout(() => setShown(false), 2200);
    return () => clearTimeout(t);
  }, [toast?.id]);
  return (
    <div className={shown ? 'toast show' : 'toast'} role="status">
      {toast?.text}
    </div>
  );
}

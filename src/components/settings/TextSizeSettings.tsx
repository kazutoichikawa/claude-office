import { saveTextSize, useTextSize } from '@/app/textSize';
import { TEXT_SIZES } from '@/domain/textSize';

/** 設定ページの「文字の大きさ」。選ぶとすぐ変わる */
export function TextSizeSettings() {
  const size = useTextSize();
  return (
    <section className="setcard" aria-labelledby="set-text">
      <h2 id="set-text">文字の大きさ</h2>
      <p className="dlead">「オフィス」と「タスク」の一覧の文字を変えます。</p>
      <fieldset className="setsizes" aria-labelledby="set-text">
        {TEXT_SIZES.map((s) => (
          <label key={s.id} className="fchip">
            <input type="radio" name="text-size" checked={s.id === size} onChange={() => saveTextSize(s.id)} />
            <span style={{ fontSize: `${13 * s.scale}px` }}>{s.label}</span>
          </label>
        ))}
      </fieldset>
      {/* 一覧の1行と同じ大きさの見本 */}
      <p className="setsample">見本：セッションとタスクの名前</p>
    </section>
  );
}

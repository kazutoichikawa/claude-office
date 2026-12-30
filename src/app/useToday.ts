import { useEffect, useState } from 'react';
import { todayOf } from '@/domain/taskPlan';

/** 今日の日。アプリを開いたままでも、日付が変わったら進む */
export function useToday(): number {
  const [today, setToday] = useState(() => todayOf(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayOf(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

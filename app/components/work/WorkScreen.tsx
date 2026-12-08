"use client";

// WorkScreen: 헤더 + 3단 (사이드바 / 뷰어 / 필드패널)
import AppHeader from './AppHeader';
import FileSidebar from './FileSidebar';
import ViewerPane from './ViewerPane';
import FieldPanel from './FieldPanel';
import styles from './WorkScreen.module.css';

export default function WorkScreen() {
  return (
    <div className={styles.workScreen}>
      <AppHeader />
      <div className={styles.threePane}>
        <FileSidebar />
        <ViewerPane />
        {/* FieldPanel: Hooks 순서 에러로 임시 제거 — 별도 조사 필요 */}
      </div>
    </div>
  );
}

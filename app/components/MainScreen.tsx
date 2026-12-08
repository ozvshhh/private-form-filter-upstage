"use client";

// MainScreen: 히어로 / 개인정보 / 결과 / 마무리 띠
import { useState, useRef } from 'react';
import { useWorkspace, FileUpload, PendingUpload } from './WorkspaceProvider';
import styles from './MainScreen.module.css';
import { Upload, Play, Lock, Shield, FileText } from 'lucide-react';

export default function MainScreen() {
  const { files, activeFileId, setActiveFileId, isUploading } = useWorkspace();
  const hasActiveWork = files.some((f) => f.stage === 'ready');

  return (
    <div className={styles.main}>
      {/* 업로드 중 오버레이 */}
      {isUploading && (
        <div className={styles.uploadOverlay}>
          <div className={styles.uploadSpinner}></div>
          <p className={styles.uploadText}>양식을 업로드하고 AI를 호출하는 중이에요...</p>
        </div>
      )}

      {/* 히어로 띠 */}
      <section className={styles.hero}>
        <div className={styles.eyebrow}>
          <span className={styles.eyebrowPill}>빈 양식 채우기</span>
        </div>
        <h1 className={styles.heroTitle}>
          양식 올리면<br />
          <span className={styles.blueWord}>AI가 칸을 찾아주고</span><br />
          내 정보가 채워져요
        </h1>
        <p className={styles.heroSub}>
          제출할 서류의 빈 양식을 올리면, AI가 입력 칸을 찾아 주고,
          전에 입력했던 프로필 값을 알맞은 칸에 채워 줍니다.
          개인정보는 내 기기 안에서만 다뤄요.
        </p>

        <Dropzone />

        {hasActiveWork && activeFileId && (
          <button className={styles.continueBtn} onClick={() => setActiveFileId(activeFileId)}>
            이어서 하기 →
          </button>
        )}

        <TrustPills />
      </section>

      {/* 개인정보 띠 */}
      <section className={styles.privacy}>
        <div className={styles.sectionHead}>
          <span className={styles.kicker}>개인정보</span>
          <h2 className={styles.sectionTitle}>세 단계면 끝나요</h2>
        </div>
        <div className={styles.flowGrid}>
          <FlowCard
            icon={
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            }
            title="내 기기에서"
            desc="양식 구조와 칸 이름만 읽어요. 값은 내 파일에 그대로 둡니다."
            accent
          />
          <div className={styles.flowTag}>보내지 않아요</div>
          <FlowCard
            icon={
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="2" width="20" height="8" rx="2" />
                <rect x="2" y="14" width="20" height="8" rx="2" />
                <line x1="6" y1="6" x2="6.01" y2="6" />
                <line x1="6" y1="18" x2="6.01" y2="18" />
              </svg>
            }
            title="서버·AI에 보내는 것"
            desc="빈 양식 구조, 칸 이름, 프로필 키뿐. 프로필 값과 채워진 파일은 보내지 않아요."
          />
        </div>
        <VerifyCard />
      </section>

      {/* 결과 띠 */}
      <section className={styles.result}>
        <div className={styles.sectionHead}>
          <span className={styles.kicker}>결과 미리보기</span>
          <h2 className={styles.sectionTitle}>원본 그대로 채워져요</h2>
        </div>
        <CompareFigure />
        <div className={styles.stepsGrid}>
          <StepCard num="1" title="양식 올리기" desc="HWP·HWPX·DOCX·PDF 파일을 드래그하거나 선택해요." />
          <StepCard num="2" title="칸 확인·입력" desc="AI가 찾은 칸을 확인하고, 프로필 값을 고르거나 직접 입력해요." />
          <StepCard num="3" title="내려받기" desc="원본 양식이나 PDF로 채워진 파일을 받아 바로 제출할 수 있어요." />
        </div>
      </section>

      {/* 마무리 띠 */}
      <section className={styles.closingBand}>
        <div className={styles.closing}>
          <div className={styles.closingInner}>
            <h2 className={styles.closingTitle}>내 정보는 잠근 채로,<br />양식만 채워 보내는 서비스</h2>
            <p className={styles.closingSub}>로그인 없이 바로 시작. 처음엔 예시 양식으로 체험해 볼 수 있어요.</p>
            <PlayDemoButton />
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <span className={styles.footerText}>private-form-filler</span>
      </footer>
    </div>
  );
}

// ── 드롭존 ────────────────────────────────────────────────
function Dropzone() {
  const { openModal, addFiles, setPendingUploads, processUploads } = useWorkspace();
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const extractFormat = (filename: string): 'hwp' | 'hwpx' | 'docx' | 'pdf' => {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    if (ext === 'hwp') return 'hwp';
    if (ext === 'hwpx') return 'hwpx';
    if (ext === 'docx') return 'docx';
    if (ext === 'pdf') return 'pdf';
    return 'hwpx';
  };

  const handleFiles = (fileList: File[]) => {
    if (fileList.length > 5) return;
    const uploads: FileUpload[] = fileList.map((file) => ({
      file,
      format: extractFormat(file.name),
      warned: false,
    }));
    const fileIds = addFiles(uploads);
    // 파일 목록에도 추가 (상태 표시용) + pendingUploads에 fileId 설정
    setPendingUploads(fileList.map((file, idx) => ({
      file,
      format: extractFormat(file.name),
      fileId: fileIds[idx],
    })));
    processUploads();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = () => setDragging(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const fileList = Array.from(e.dataTransfer.files);
    if (fileList.length === 0) return;
    handleFiles(fileList);
  };

  const handleSelect = () => inputRef.current?.click();

  return (
    <div
      className={`${styles.dropzone} ${dragging ? styles.dragging : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className={styles.dropzoneInner}>
        <div className={styles.iconChipLg}>
          <Upload size={28} strokeWidth={2.2} />
        </div>
        <h3 className={styles.dropzoneTitle}>빈 양식을 올려 주세요</h3>
        <div className={styles.dropzoneActions}>
          <button className={styles.primaryBtn} onClick={handleSelect}>
            파일 선택
          </button>
          <PlayDemoButtonSmall />
        </div>
        <div className={styles.formatChips}>
          <span className={styles.formatChip}><span className={styles.formatChipText}>HWP</span></span>
          <span className={styles.formatChip}><span className={styles.formatChipText}>HWPX</span></span>
          <span className={styles.formatChip}><span className={styles.formatChipText}>DOCX</span></span>
          <span className={styles.formatChip}><span className={styles.formatChipText}>PDF</span></span>
        </div>
        <p className={styles.dropzoneSub}>한 번에 최대 5개까지 올릴 수 있어요.</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".hwp,.hwpx,.docx,.pdf"
        className={styles.hiddenInput}
        onChange={(e) => {
          const fileList = Array.from(e.target.files || []);
          if (fileList.length) handleFiles(fileList);
        }}
      />
    </div>
  );
}

function PlayDemoButtonSmall() {
  const { enterDemoMode } = useWorkspace();
  return (
    <button className={styles.secondaryBtn} onClick={enterDemoMode}>
      <Play size={16} />
      체험하기
    </button>
  );
}

// ── 신뢰 pill ──────────────────────────────────────────────
function TrustPills() {
  return (
    <ul className={styles.trustList}>
      <TrustPill icon={<Lock size={16} />} text="내 정보는 기기 밖으로 나가지 않아요" />
      <TrustPill icon={<Shield size={16} />} text="빈 양식만 서버로 보내요" />
      <TrustPill icon={<FileText size={16} />} text="채워진 파일은 브라우저에서 만들어요" />
    </ul>
  );
}

function TrustPill({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <li className={styles.trustPill}>
      {icon}
      <span>{text}</span>
    </li>
  );
}

// ── 흐름 카드 ──────────────────────────────────────────────
function FlowCard({ icon, title, desc, accent }: { icon: React.ReactNode; title: string; desc: string; accent?: boolean }) {
  return (
    <div className={`${styles.flowCard} ${accent ? styles.accent : ''}`}>
      <div className={styles.flowIcon}>{icon}</div>
      <h3 className={styles.flowTitle}>{title}</h3>
      <p className={styles.flowDesc}>{desc}</p>
    </div>
  );
}

function VerifyCard() {
  return (
    <div className={styles.verify}>
      <div className={styles.verifyInner}>
        <h3 className={styles.verifyTitle}>직접 확인할 수 있어요</h3>
        <div className={styles.codeChip}>
          <span className={styles.codeLabel}>서버 로그</span>
          <span className={styles.codeText}>양식 구조 · 칸 이름 · 프로필 키</span>
        </div>
        <p className={styles.verifyDesc}>
          브라우저 개발자 도구 네트워크 탭에서 확인해 보세요. 프로필 값과 채워진 파일은 보이지 않아요.
        </p>
      </div>
    </div>
  );
}

// ── 비교 그림 ──────────────────────────────────────────────
function CompareFigure() {
  return (
    <figure className={styles.compare}>
      <div className={styles.compareLeft}>
        <div className={`${styles.paper} ${styles.paperEmpty}`}>
          <div className={styles.paperLine1} />
          <div className={styles.paperLine2} />
          <div className={styles.paperLine3} />
        </div>
        <figcaption className={styles.compareCap}>빈 양식</figcaption>
      </div>
      <div className={styles.compareArrow}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
          <path d="M5 12h14M12 5l7 7-7 7" />
        </svg>
      </div>
      <div className={styles.compareRight}>
        <div className={`${styles.paper} ${styles.paperFilled}`}>
          <div className={styles.paperLine1Filled} />
          <div className={styles.paperLine2Filled} />
          <div className={styles.paperLine3Filled} />
        </div>
        <figcaption className={styles.compareCap}>채워진 양식</figcaption>
      </div>
    </figure>
  );
}

// ── 단계 카드 ──────────────────────────────────────────────
function StepCard({ num, title, desc }: { num: string; title: string; desc: string }) {
  return (
    <div className={styles.stepCard}>
      <div className={styles.stepNum}>{num}</div>
      <h3 className={styles.stepTitle}>{title}</h3>
      <p className={styles.stepDesc}>{desc}</p>
    </div>
  );
}

// ── 체험하기 버튼 ──────────────────────────────────────────
function PlayDemoButton() {
  const { enterDemoMode } = useWorkspace();
  return (
    <button className={styles.playDemoBtn} onClick={enterDemoMode}>
      <Play size={18} />
      체험하기
    </button>
  );
}

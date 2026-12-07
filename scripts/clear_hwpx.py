#!/usr/bin/env python3
"""
HWPX 파일에서 사용자 입력(값)을 제거하고 레이블만 남긴 blank 버전 생성.

HWPX는 ZIP 형식의 OWPML 문서. Contents/section*.xml 에 <hp:t> 태그로 텍스트 저장.
레이블과 값을 구분하기 위해 간단한 휴리스틱 사용:
- 한글/영어 단어 1~2개 수준이고 일반적인 양식 항목명 패턴이면 레이블로 간주 → 유지
- 그 외(숫자, 날짜, 긴 텍스트, 인명 등)는 값으로 간주 → 빈 문자열로 제거
"""

import os
import re
import shutil
import zipfile
from pathlib import Path

DATA_DIR = Path("/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/data")
ANSWER_DIR = DATA_DIR / "answer"
TEST_DIR = DATA_DIR / "test"

# 주요 양식 레이블 목록 (이 목록에 있으면 유지, 나머지는 모두 제거)
KNOWN_LABELS = {
    # 개인정보
    '이름', '성명', '주민등록번호', '생년월일', '성별', '연령', '나이',
    '주소', '우편번호', '전화번호', '연락처', '휴대폰', '핸드폰', '이메일',
    '학번', '학교', '학교명', '대학교', '대학원', '소속', '학과', '학과명',
    '학년', '학기', '전공', '부전공', '복수전공', '트랙', '학부',
    '교수', '지도교수', '담당자', '담당자명',
    # 계좌/결제
    '계좌번호', '은행', '예금주', '예금주명', '카드번호', '결제수단',
    # 날짜/시간
    '날짜', '일시', '시작일', '종료일', '기간', '마감일', '제출기한',
    '작성일자', '제출일', '접수일', '처리일자',
    # 문서/서류
    '제목', '문서제목', '문서번호', '발급일', '발급기관', '발급처',
    '사본', '원본', '등본', '초본', '증명서', '자격증', '면허증',
    '사진', '이미지', '파일', '첨부파일', '첨부', '자료',
    # 서명/확인
    '서명', '날인', '인', '확인', '승인', '반려', '보완', '요청',
    '제출', '접수', '처리', '완료', '진행중', '대기중', '취소', '환불',
    # 프로젝트/과제
    '과제명', '프로젝트명', '연구제목', '연구주제', '연구기간',
    '연구책임자', '공동연구자', '참여연구원', '참여기관',
    # 출장/여행
    '출장지', '여행지', '목적지', '경유지', '출발지', '도착지',
    '출장목적', '여행목적', '방문목적', '목적',
    '일정', '여행일정', '출장일정', '출발일', '도착일',
    '장소', '회의장소', '행사장소',
    # 금액/예산
    '금액', '예산', '비용', '교통비', '식비', '숙박비', '일비',
    '총액', '합계', '잔액',
    # 기타
    '비고', '참고사항', '유의사항', '주의사항', '안내사항',
    '작성요령', '작성방법', '제출방법', '문의처',
    '수신', '발신', '참조', '사본수신',
    '신청인', '신청자', '신청일자', '신청사유', '신청내용',
    '심사결과', '심사위원', '심사평', '평가결과',
    '대상', '대상자', '참가자', '참가인원', '선정인원',
    '기관명', '회사명', '업체명', '단체명', '학회명',
}

KNOWN_HINTS = {
    '(학번)', '(과제명)', '(프로젝트명)', '(연구제목)',
    '(회사명)', '(부서명)', '(직위)',
    '(전화번호)', '(휴대폰번호)', '(이메일)',
    '(주소)', '(우편번호)',
    '(계좌번호)', '(은행명)', '(예금주)',
    '(생년월일)', '(성별)',
}


# 간단한 한국어 성씨 목록 (성에서 시작하는 2-3음절 텍스트는 인명으로 간주)
KOREAN_SURNAMES = {
    '김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서',
    '신', '권', '황', '안', '송', '류', '홍', '전', '고', '문', '양', '손', '배',
    '백', '허', '남', '심', '노', '염', '어', '금', '마', '엄', '여', '차', '도',
    '나', '우', '주', '진', '지', '하', '현',
}


def is_label(text: str) -> bool:
    """텍스트가 레이블(양식 항목명)인지 값(사용자 입력)인지 판별."""
    text = text.strip()
    if not text:
        return True  # 빈 텍스트는 그대로 유지
    
    # 알려진 레이블 또는 힌트면 유지
    if text in KNOWN_LABELS:
        return True
    if text in KNOWN_HINTS:
        return True
    
    # 숫자 포함 → 값 (날짜, 금액, 학번 등)
    if re.search(r'\d', text):
        return False
    
    # 특수 마커 포함 → 값
    if re.search(r'[·○●◦›■✓]', text):
        return False
    
    # 공백 포함 → 값 (예: "김 종 면")
    if ' ' in text or '\t' in text:
        return False
    
    # 9자 이상 → 값
    if len(text) > 8:
        return False
    
    # 영숫자 3자 이상 연속 → 값 (예: SUMTECH, 2023, ICT)
    if re.search(r'[A-Za-z0-9]{3,}', text):
        return False
    
    # 한글 2-3음절 + 흔한 성씨로 시작 → 인명 가능성 높음 → 값으로 간주
    if re.match(r'^[\uAC00-\uD7A3]{2,3}$', text):
        if text[0] in KOREAN_SURNAMES and text not in KNOWN_LABELS:
            return False
    
    # 기관/대학명 패턴 → 값 (예: 울산대학교, ○○대학교, ○○회사, ○○학회 등)
    if re.match(r'^[\uAC00-\uD7A3]+(대학교|대학|학교|회사|업체|단체|학회|기관|연구소|센터|재단|협회|위원회)$', text):
        return False
    
    # 법령/규정명 등 닫는 인용부호로 끝나는 텍스트 → 값
    if text.endswith('」') or text.endswith('》') or text.endswith('』'):
        return False
    
    # 일반 한국어 단어지만 양식 레이블이 아닌 경우 → 값 (예: 학부생, 대학원생 등)
    COMMON_WORD_VALUES = {
        '학부생', '대학원생', '고등학생', '중학생', '초등학생', '유학생',
        '남', '여', '있음', '없음', '완료', '대기', '진행중', '취소',
        '성공', '실패', '합격', '불합격', '승인', '반려',
    }
    if text in COMMON_WORD_VALUES:
        return False
    
    # 단독 기호 → 값
    if text in {'-', '–', '—', '·', '○', '●', '□', '■', '△', '▲', '▽', '▼'}:
        return False
    
    # 그 외 짧은 텍스트 → 레이블로 간주
    return True


def clear_hwpx_text(src_path: Path, dst_path: Path):
    """HWPX 파일에서 사용자 입력(값)을 제거한 blank 버전 생성."""
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    
    # ZIP 내용 읽기
    with zipfile.ZipFile(src_path, 'r') as zin:
        items = {name: zin.read(name) for name in zin.namelist()}
    
    # section XML 파일 처리
    for name in list(items.keys()):
        if re.match(r'Contents/section\d+\.xml$', name):
            xml_content = items[name].decode('utf-8')
            
            # <hp:t>...</hp:t> 태그 내부 텍스트를 처리
            def replace_text(m):
                full_tag = m.group(0)
                inner = m.group(1)
                if is_label(inner):
                    return full_tag  # 레이블은 유지
                else:
                    # 값은 빈 문자열로 (태그는 유지)
                    return f'<hp:t></hp:t>'
            
            # <hp:t> 내용이 </hp:t> 사이에 있는 경우
            xml_content = re.sub(r'<hp:t>([^<]*)</hp:t>', replace_text, xml_content)
            # <hp:t/> 자기닫힘 태그는 그대로
            
            items[name] = xml_content.encode('utf-8')
    
    # 새 HWPX 작성
    with zipfile.ZipFile(dst_path, 'w', zipfile.ZIP_DEFLATED) as zout:
        for name, data in items.items():
            zout.writestr(name, data)
    
    print(f"  생성: {dst_path}")


def main():
    # 원본 파일 복사 → answer/
    hwpx_files = list(DATA_DIR.glob("*.hwpx"))
    print(f"처리할 HWPX 파일: {len(hwpx_files)}개")
    
    for src in hwpx_files:
        basename = src.name
        answer_path = ANSWER_DIR / basename
        test_path = TEST_DIR / basename
        
        # 원본 → answer/
        shutil.copy2(src, answer_path)
        print(f"복사: {answer_path}")
        
        # blank 버전 → test/
        clear_hwpx_text(src, test_path)
    
    print(f"\n완료:")
    print(f"  answer/: {len(list(ANSWER_DIR.glob('*.hwpx')))}개")
    print(f"  test/: {len(list(TEST_DIR.glob('*.hwpx')))}개")


if __name__ == "__main__":
    main()

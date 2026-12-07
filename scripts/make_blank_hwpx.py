#!/usr/bin/env python3
"""
data/answer/*.hwpx (작성 완료본)에서 사용자 입력·서명·사진을 제거해
data/test/*.hwpx (빈 서식)을 만든다.

- 텍스트: <hp:t> 노드 중 "사용자가 채운 값"만 비우거나 빈 칸 형태로 바꾼다.
  양식 제목·항목명·안내문·고정 기관 정보(연구책임자, 사업명 등)는 유지한다.
- 이미지: 로고(image1)만 남기고 서명/사진/영수증 등 모든 <hp:pic>과 BinData를 삭제한다.
- 미리보기(PrvText/PrvImage)에 값이 남지 않도록 다시 만들거나 삭제한다.

사용법: python3 scripts/make_blank_hwpx.py
"""
import re
import zipfile
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
ANSWER, TEST = DATA / "answer", DATA / "test"

LOGO_FILES = ("02", "03")  # 학교 로고(image1)가 있는 서식. 05의 image1은 영수증이라 삭제
DATE_BLANK = "          년       월       일"
DATE_RE = re.compile(r"\d{4}\s*년\s*\d+\s*월\s*\d+\s*일")

# 파일별: 노드 전체 텍스트(strip) -> 대체 텍스트. 대체가 없으면 ''로 비움.
_ID_BLOCK = {  # 02, 03 공통 인적사항/대회 개요 값
    "이하은": "", "ICT융합학부": "", "20232011": "", "2학년": "",
    "010-2797-4660": "", "dlgkdms4660@gmail.com": "",
    "경진대회 지원 프로그램": "",
    "IITP(정보통신평가기획원) / 울산대학교 SW중심대학사업단": "",
    "SUMTECH Hackathon 2026": "",
    "-주최: 과학기술정보통신부, 정보통신기획평가원, SW중심대학사업단": "-주최: ",
    "-주관: 국립순천대학교, 목원대학교, 선문대학교, 신한대학교, 울산대학교, 조선대학교, 중앙대학교, 한국공학대학교, 한신대학교, 한양대학교 ERICA": "-주관: ",
    "2026.10.29.(목) ~ 2026.10.30.(금)": "",
    "조선대학교 / 광주창조경제혁신센터": "",
}
RULES = {
    "01": {
        "SW중심대학(1단계 3차년도)": "", "ICT융합학부": "", "학부생": "", "이하은": "",
        "(20232011)": "()", "2026.10.28. ~ 2026.10.30": "",
        "광주(조선대학교, 광주창조경제혁신센터)": "", "-": "",
        "SUMTECH Hackathon 2026": "",
        "○ 목적 : SUMTECH Hackathon 2026 대회 참가": "○ 목적 : ",
        "○ 일시 : 2026.10.28.~2026.10.30.": "○ 일시 : ",
        "○ 장소": "○ 장소 : ",
        "신청인 : 이하은": "신청인 : ",
    },
    "02": {
        **_ID_BLOCK,
        "경진대회 지원 프로그램": "",
        # 세부계획서 본문
        **{k: "" for k in [
            "○ 대회명 : SUMTECH Hackathon 2026 (SW중심대학 연합 해커톤)",
            "○ 주최·주관 : 과학기술정보통신부, 정보통신기획평가원, SW중심대학사업단 / 10개 SW중심대학 공동 주관",
            "○ 규모 : SW중심대학 학생 약 20개 팀 참가, 팀 단위 경진",
            "○ 2026.10.28.(수) : 원거리 참가에 따른 전일 출발 및 광주 이동",
            "※ 시간대별 세부 일정은 주최 측 공지에 따름",
        ]},
        "신청자 : 이하은": "신청자 : ",
    },
    "03": {**_ID_BLOCK, "작성자 : 이하은": "작성자 : "},
    "05": {"성명 : 이하은            학번 : 20232011": "성명 :                         학번 : "},
    "06": {"ICT융합학부": "", "이하은": "", "2학년": "", "040204-3": "", "∨": ""},
}
# 시작 문구로 판별하는 긴 값(문단 단위 입력)
PREFIX_BLANK = {
    "01": [": 조선대학교", ": 광주창조경제혁신센터", "※ 대회 일정은"],
    "02": ["○ 성격 :", "○ 2026.10.29.(목)", "○ 2026.10.30.(금)"],
    "03": ["【참가 결과】", "【개발 서비스】", "【역할】", "【활동 내용】", "【느낀 점】", "활동 기록 :"],
}
# 앞뒤 공백까지 포함된 문자열에서 이름이 들어간 노드는 정규식으로 처리
REGEX_RULES = {
    "02": [(r"^\s*신청자 : 이하은\s*$", "신청자 : ")],
}


def blank_text(key: str, inner: str) -> str:
    plain = re.sub(r"<[^>]+>", "", inner)
    s = plain.strip()
    if not s:
        return inner
    for pat, rep in REGEX_RULES.get(key, []):
        if re.match(pat, plain):
            return rep
    if s in RULES[key]:
        return RULES[key][s]
    if any(s.startswith(p) for p in PREFIX_BLANK.get(key, [])):
        return ""
    if DATE_RE.search(s):
        return DATE_RE.sub(DATE_BLANK, inner)
    return inner


def process_section(key: str, xml: str) -> str:
    keep = {"image1"} if key in LOGO_FILES else set()
    # 로고 외 그림 제거
    def drop_pic(m):
        refs = re.findall(r'binaryItemIDRef="([^"]+)"', m.group(0))
        return m.group(0) if refs and all(r in keep for r in refs) else ""
    xml = re.sub(r"<hp:pic\b.*?</hp:pic>", drop_pic, xml, flags=re.S)
    # 값 비우기 ("<hp:t/>"는 건드리지 않음)
    return re.sub(r"<hp:t>(.*?)</hp:t>",
                  lambda m: f"<hp:t>{blank_text(key, m.group(1))}</hp:t>", xml, flags=re.S)


def build(src: Path, dst: Path):
    key = src.name[:2]
    zin = zipfile.ZipFile(src)
    items = {i.filename: (i, zin.read(i.filename)) for i in zin.infolist()}

    section = process_section(key, items["Contents/section0.xml"][1].decode("utf-8"))
    used = set(re.findall(r'binaryItemIDRef="([^"]+)"', section))

    hpf = items["Contents/content.hpf"][1].decode("utf-8")
    removed = []
    for m in re.finditer(r'<opf:item id="([^"]+)" href="(BinData/[^"]+)"[^>]*/>', hpf):
        if m.group(1) not in used:
            removed.append((m.group(0), m.group(2)))
    for tag, href in removed:
        hpf = hpf.replace(tag, "")
        items.pop(href, None)

    header = items["Contents/header.xml"][1].decode("utf-8")
    gone = {Path(h).name for _, h in removed}
    for m in re.finditer(r'<hh:binItem [^>]*BinData="([^"]+)"[^>]*/>', header):
        if m.group(1) in gone:
            header = header.replace(m.group(0), "")
    header = re.sub(r'<hh:binDataList itemCnt="\d+"></hh:binDataList>', "", header)
    header = re.sub(r'<hh:binDataList itemCnt="\d+"/>', "", header)
    left = len(re.findall(r"<hh:binItem ", header))
    header = re.sub(r'(<hh:binDataList itemCnt=")\d+(")', rf"\g<1>{left}\2", header)

    # 미리보기: 이미지 삭제, 텍스트는 새 본문 기준으로 재생성
    items.pop("Preview/PrvImage.png", None)
    preview = "\n".join(
        f"<{t}>" for t in re.findall(r"<hp:t>([^<]+)</hp:t>", section) if t.strip()
    ) + "\n"

    items["Contents/section0.xml"] = (items["Contents/section0.xml"][0], section.encode("utf-8"))
    items["Contents/content.hpf"] = (items["Contents/content.hpf"][0], hpf.encode("utf-8"))
    items["Contents/header.xml"] = (items["Contents/header.xml"][0], header.encode("utf-8"))
    if "Preview/PrvText.txt" in items:
        items["Preview/PrvText.txt"] = (items["Preview/PrvText.txt"][0], preview.encode("utf-8"))

    dst.parent.mkdir(parents=True, exist_ok=True)
    order = ["mimetype"] + [n for n in items if n != "mimetype"]
    with zipfile.ZipFile(dst, "w") as zout:
        for name in order:
            info, data = items[name]
            ctype = zipfile.ZIP_STORED if name == "mimetype" else zipfile.ZIP_DEFLATED
            zout.writestr(zipfile.ZipInfo(name, date_time=info.date_time), data, compress_type=ctype)
    print(f"생성: {dst.name}  (삭제한 이미지 {len(removed)}개)")


def main():
    for old in TEST.glob("*.hwpx"):
        old.unlink()
    for src in sorted(ANSWER.glob("*.hwpx")):
        build(src, TEST / src.name)


if __name__ == "__main__":
    main()

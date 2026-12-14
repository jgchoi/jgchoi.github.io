
import time
import shlex
from pathlib import Path


# ==========================================
# 사용자 설정
# ==========================================

MIN_DUPLICATE_LINES = 3

PROGRESS_INTERVAL = 10000


# ==========================================
# 시간 표시
# ==========================================

def format_time(seconds):
    seconds = max(0, int(seconds))

    hours = seconds // 3600
    minutes = (seconds % 3600) // 60
    secs = seconds % 60

    if hours:
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"

    return f"{minutes:02d}:{secs:02d}"


# ==========================================
# 중복 구간 검색 및 제거
# ==========================================

def remove_repeated_blocks(lines, log_file):

    total = len(lines)

    # 줄바꿈 문자를 제외한 비교용 데이터
    keys = [
        line.rstrip('\r\n')
        for line in lines
    ]

    # 결과에 남겨둘 원본 줄의 인덱스
    result = []

    # 처음 3줄 패턴별 등장 위치 저장
    pattern_index = {}

    i = 0
    removed = 0
    blocks = 0

    start_time = time.monotonic()
    last_progress = start_time

    while i < total:

        duplicate_length = 0

        # 최소 중복 길이 확인
        if total - i >= MIN_DUPLICATE_LINES:

            pattern = tuple(
                keys[i:i + MIN_DUPLICATE_LINES]
            )

            # 이전에 동일한 3줄 패턴이 등장한 위치
            candidates = pattern_index.get(pattern, [])

            # 가장 긴 후보부터 검사
            for start in candidates:

                length = len(result) - start

                # 남은 원본 줄보다 길면 검사 불필요
                if length > total - i:
                    continue

                # 실제 텍스트를 한 줄씩 정확하게 비교
                matched = True

                for offset in range(length):

                    previous_key = keys[result[start + offset]]
                    current_key = keys[i + offset]

                    if previous_key != current_key:
                        matched = False
                        break

                if matched:
                    duplicate_length = length
                    break

        # ==================================
        # 중복 발견
        # ==================================

        if duplicate_length:

            start_line = i + 1
            end_line = i + duplicate_length

            blocks += 1
            removed += duplicate_length

            header = (
                f"\n{'=' * 70}\n"
                f"[중복 구간 삭제 #{blocks}]\n"
                f"원본 줄 번호: {start_line} ~ {end_line}\n"
                f"삭제 줄 수: {duplicate_length}\n"
                f"{'-' * 70}\n"
            )

            print(
                f"\n[삭제 #{blocks}] "
                f"원본 {start_line:,}~{end_line:,}줄 "
                f"({duplicate_length:,}줄)"
            )

            # 삭제된 텍스트 전체 기록
            log_file.write(header)

            for j in range(i, i + duplicate_length):
                log_file.write(lines[j])

            log_file.write(
                f"\n{'=' * 70}\n"
            )

            # 중복 부분 건너뛰기
            i += duplicate_length

        # ==================================
        # 중복이 아닌 경우
        # ==================================

        else:

            result.append(i)

            # 결과의 마지막 3줄 패턴을 색인에 등록
            if len(result) >= MIN_DUPLICATE_LINES:

                start = len(result) - MIN_DUPLICATE_LINES

                pattern = tuple(
                    keys[result[start + offset]]
                    for offset in range(MIN_DUPLICATE_LINES)
                )

                pattern_index.setdefault(
                    pattern, []
                ).append(start)

            i += 1

        # ==================================
        # 진행률 표시
        # ==================================

        now = time.monotonic()

        if (
            i % PROGRESS_INTERVAL == 0
            or now - last_progress >= 1
            or i == total
        ):

            elapsed = now - start_time

            percent = (
                i / total * 100
                if total else 100
            )

            speed = (
                i / elapsed
                if elapsed > 0 else 0
            )

            remaining = (
                (total - i) / speed
                if speed > 0 else 0
            )

            print(
                f"\r진행률: {percent:6.2f}% "
                f"| {i:,}/{total:,}줄 "
                f"| 속도: {speed:,.0f}줄/초 "
                f"| 삭제 구간: {blocks:,}개 "
                f"| 삭제 줄: {removed:,}줄 "
                f"| 경과: {format_time(elapsed)} "
                f"| 남은 시간: {format_time(remaining)}",
                end="",
                flush=True
            )

            last_progress = now

    elapsed = time.monotonic() - start_time

    print("\n")

    return result, removed, blocks, elapsed


# ==========================================
# 메인 프로그램
# ==========================================

def main():

    print("=" * 70)
    print("TXT 연속 중복 구간 제거 프로그램")
    print("=" * 70)

    print(f"\n최소 중복 줄 수: {MIN_DUPLICATE_LINES}")
    print("중복 조건: 바로 붙어 있는 동일 구간만 제거")

    raw_path = input(
        "\nTXT 파일을 터미널로 드래그하세요.\n> "
    ).strip()

    try:

        parts = shlex.split(raw_path)

        if len(parts) != 1:
            print("파일 경로를 하나만 입력해 주세요.")
            return

        path = Path(parts[0]).expanduser()

        if not path.is_file():
            print("파일을 찾을 수 없습니다.")
            return

        # UTF-8 우선, 실패하면 CP949
        try:
            with path.open(
                'r',
                encoding='utf-8-sig',
                newline=''
            ) as f:
                lines = f.readlines()

        except UnicodeDecodeError:
            with path.open(
                'r',
                encoding='cp949',
                newline=''
            ) as f:
                lines = f.readlines()

        total = len(lines)

        print(f"\n파일명: {path.name}")
        print(f"전체 줄 수: {total:,}")

        output_path = path.with_name(
            path.stem + "_중복제거.txt"
        )

        log_path = path.with_name(
            path.stem + "_중복제거_log.txt"
        )

        print("\n중복 검사 시작...\n")

        with log_path.open(
            'w',
            encoding='utf-8-sig',
            newline=''
        ) as log_file:

            cleaned_indices, removed, blocks, elapsed = (
                remove_repeated_blocks(
                    lines,
                    log_file
                )
            )

            log_file.write(
                f"\n\n{'=' * 70}\n"
                f"[최종 작업 결과]\n"
                f"원본 줄 수: {total:,}\n"
                f"삭제 줄 수: {removed:,}\n"
                f"삭제 구간 수: {blocks:,}\n"
                f"남은 줄 수: {len(cleaned_indices):,}\n"
                f"처리 시간: {format_time(elapsed)}\n"
                f"{'=' * 70}\n"
            )

        # 결과 파일 저장
        with output_path.open(
            'w',
            encoding='utf-8-sig',
            newline=''
        ) as output_file:

            for index in cleaned_indices:
                output_file.write(lines[index])

        # ==================================
        # 최종 결과
        # ==================================

        print("\n" + "=" * 70)
        print("[작업 완료]")
        print("=" * 70)

        print(f"원본 줄 수: {total:,}")
        print(f"삭제된 줄 수: {removed:,}")
        print(f"삭제된 구간 수: {blocks:,}")
        print(f"최종 줄 수: {len(cleaned_indices):,}")
        print(f"총 처리 시간: {format_time(elapsed)}")

        print("\n[저장된 파일]")
        print(f"결과: {output_path}")
        print(f"로그: {log_path}")

        print("=" * 70)

    except KeyboardInterrupt:
        print("\n\n작업이 중단되었습니다.")

    except Exception as e:
        print(f"\n오류 발생: {e}")


if __name__ == "__main__":
    main()
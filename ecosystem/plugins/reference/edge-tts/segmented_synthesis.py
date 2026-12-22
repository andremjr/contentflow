"""Synthesize bounded text segments into one continuous MP3 stream."""

import argparse
import asyncio
import re
import sys
from pathlib import Path


PLUGIN_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(PLUGIN_ROOT / "vendor" / "edge-tts-7.3.1"))

from edge_tts import Communicate  # noqa: E402


MAX_SEGMENT_BYTES = 700
MIN_SENTENCE_BYTES = 180
SENTENCE_BOUNDARY = re.compile(r'[.!?…]["”’)]?\s+|\n{2,}')


def split_text(text: str, max_bytes: int = MAX_SEGMENT_BYTES) -> list[str]:
    """Keep every character while preferring sentence and then word boundaries."""
    segments = []
    start = 0
    while start < len(text):
        end = start
        size = 0
        while end < len(text):
            next_size = len(text[end].encode("utf-8"))
            if size + next_size > max_bytes:
                break
            size += next_size
            end += 1
        if end == len(text):
            segments.append(text[start:end])
            break
        if end == start:
            raise ValueError("A character exceeds the segment byte limit")
        candidate = text[start:end]
        sentence_ends = [
            match.end()
            for match in SENTENCE_BOUNDARY.finditer(candidate)
            if len(candidate[: match.end()].encode("utf-8")) >= MIN_SENTENCE_BYTES
        ]
        if sentence_ends:
            end = start + sentence_ends[-1]
        else:
            spaces = [match.end() for match in re.finditer(r"\s+", candidate)]
            if spaces:
                end = start + spaces[-1]
            elif end < len(text):
                raise ValueError("A word exceeds the segment byte limit")
        segments.append(text[start:end])
        start = end
    return segments


async def synthesize(args: argparse.Namespace) -> None:
    text = Path(args.file).read_text(encoding="utf-8").strip()
    segments = split_text(text)
    if not segments:
        raise ValueError("The input text is empty")
    with Path(args.write_media).open("wb") as output:
        for segment in segments:
            received_audio = False
            communicate = Communicate(
                segment.strip(),
                voice=args.voice,
                rate=args.rate,
                volume=args.volume,
                pitch=args.pitch,
            )
            async for packet in communicate.stream():
                if packet["type"] == "audio":
                    output.write(packet["data"])
                    received_audio = True
            if not received_audio:
                raise RuntimeError("A segment returned no audio")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    parser.add_argument("--voice", required=True)
    parser.add_argument("--rate", required=True)
    parser.add_argument("--volume", required=True)
    parser.add_argument("--pitch", required=True)
    parser.add_argument("--write-media", required=True)
    asyncio.run(synthesize(parser.parse_args()))


if __name__ == "__main__":
    main()

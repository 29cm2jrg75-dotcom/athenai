#!/usr/bin/env python3
"""Render two exact 12-second instructional animations; no browser, network or audio.

Optional regeneration dependency: Pillow, DejaVu Sans and FFmpeg with libx264.
Checked-in MP4, PNG and VTT files make normal Node builds independent of them.
"""
import json
from pathlib import Path
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist' / 'media'
OUT.mkdir(parents=True, exist_ok=True)
SCENARIO = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e',
    "import {SCENARIOS} from './scripts/discovery-data.mjs'; process.stdout.write(JSON.stringify(SCENARIOS[0]));"
], cwd=ROOT, text=True))
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FONTS = {n: ImageFont.truetype(FONT, n) for n in [22, 24, 26, 28, 32, 38]}
TITLE = ImageFont.truetype(BOLD, 44)
BG, PANEL, TEXT, MUTED, GREEN, LINE = '#080e0b', '#101e15', '#e5f2e8', '#a8bfaf', '#77f59a', '#34523e'
W, H, FPS, SECONDS = 720, 1280, 15, 12


def wrapped(draw, text, xy, font, width, fill=TEXT, spacing=8):
    words = text.split()
    line, y = '', xy[1]
    for word in words + [None]:
        candidate = line + (' ' if line else '') + (word or '')
        if word is None or (line and draw.textlength(candidate, font=font) > width):
            draw.text((xy[0], y), line, font=font, fill=fill)
            y += font.size + spacing
            line = word or ''
        else:
            line = candidate
    return y


def frame(lang, frame_number):
    ru = lang == 'ru'
    t = SCENARIO[lang]
    count = min(3, frame_number // (FPS * 3))
    image = Image.new('RGB', (W, H), BG)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((36, 36, 684, 99), 16, outline=LINE, width=2)
    draw.text((58, 51), 'ATHENOS / HALAB', font=FONTS[28], fill=GREEN)
    draw.text((508, 55), 'DEMO · 12s', font=FONTS[22], fill=MUTED)
    wrapped(draw, 'Не потерять условие задачи' if ru else 'Keep the task condition', (40, 138), TITLE, 640)
    wrapped(draw, 'Учебная анимация · без реальных действий' if ru else 'Learning animation · no real actions', (42, 274), FONTS[26], 620, MUTED)
    draw.text((42, 367), 'УСЛОВИЯ ПЕРЕДАЧИ' if ru else 'HANDOFF CONDITIONS', font=FONTS[24], fill=GREEN)
    for i, criterion in enumerate(t['criteria']):
        y = 425 + i * 172
        active = i < count
        draw.rounded_rectangle((36, y, 684, y + 152), 16, fill=PANEL, outline=GREEN if active else LINE, width=2)
        draw.rounded_rectangle((58, y + 24, 90, y + 56), 5, outline=GREEN if active else MUTED, width=2, fill=GREEN if active else PANEL)
        if active:
            draw.line([(64, y + 39), (73, y + 48), (85, y + 31)], fill=BG, width=4)
        wrapped(draw, criterion, (112, y + 20), FONTS[24], 544, TEXT if active else MUTED, 7)
    draw.rounded_rectangle((36, 971, 684, 1098), 16, fill=PANEL, outline=LINE, width=2)
    label = f'Учебные условия: {count}/3' if ru else f'Learning conditions: {count}/3'
    draw.text((58, 990), label, font=FONTS[32], fill=GREEN if count == 3 else TEXT)
    wrapped(draw, 'Отметки моделируют проверку, не подтверждают её.' if ru else 'Checkmarks model verification; they do not prove it.', (58, 1040), FONTS[22], 604, MUTED, 3)
    wrapped(draw, 'Откройте сценарий → измените условия → поделитесь результатом' if ru else 'Open the scenario → change conditions → share the result', (42, 1132), FONTS[26], 630, TEXT, 7)
    draw.rounded_rectangle((40, 1241, 680, 1247), 3, fill=LINE)
    draw.rounded_rectangle((40, 1241, 40 + max(3, int(640 * (frame_number + 1) / (FPS * SECONDS))), 1247), 3, fill=GREEN)
    return image


def build(lang):
    stem = f'halab-lost-condition-{lang}'
    poster = OUT / (stem + '.png')
    frame(lang, FPS * 9).save(poster, optimize=True)
    target = OUT / (stem + '.mp4')
    command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
               '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'medium',
               '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-map_metadata', '-1', str(target)]
    process = subprocess.Popen(command, stdin=subprocess.PIPE)
    try:
        for n in range(FPS * SECONDS):
            process.stdin.write(frame(lang, n).tobytes())
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError('FFmpeg did not finish successfully')
    except BaseException:
        process.kill()
        process.wait()
        raise
    cues = ['Сначала определите три условия передачи.' if lang == 'ru' else 'First, identify the three handoff conditions.'] + SCENARIO[lang]['criteria']
    vtt = 'WEBVTT\n\n' + '\n\n'.join(f'{i+1}\n00:00:{i*3:02d}.000 --> 00:00:{(i+1)*3:02d}.000\n{text}' for i, text in enumerate(cues)) + '\n'
    (OUT / (stem + '.vtt')).write_text(vtt)
    actual = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', str(target)], text=True))
    if float(actual['format']['duration']) != SECONDS or actual['streams'][0]['codec_name'] != 'h264':
        raise RuntimeError('Video read-back metadata does not match the storyboard')
    return {'language': lang, 'path': str(target.relative_to(ROOT)), 'bytes': target.stat().st_size, 'seconds': SECONDS, 'readback': actual}


if __name__ == '__main__':
    print(json.dumps([build(lang) for lang in ['ru', 'en']], ensure_ascii=False))

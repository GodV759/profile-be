import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/**
 * Ranh giới giữa các module, kiểm tra bằng import thật trong `src/`.
 *
 * - Module nghiệp vụ chỉ dùng module nghiệp vụ khác qua API công khai của nó:
 *   `*.module`, `*.service` (provider được export) và `*.schemas` (kiểu và schema của hợp đồng).
 * - Các module tầng dưới không import ngược lên module dùng chúng.
 */
const SRC = import.meta.dirname;
const FEATURES = ['auth', 'content', 'health', 'media', 'photos', 'posts'];
const PUBLIC_API = /\.(module|service|schemas)\.js$/;
/** Ai được dùng ai, cho các module mà module khác phụ thuộc vào. */
const LOWER: Record<string, string[]> = {
  common: ['config'],
  config: [],
  prisma: ['config', 'generated'],
  revalidate: ['config'],
  media: ['common', 'config', 'generated', 'prisma', 'revalidate'],
};

type Import = { from: string; file: string; target: string; targetFile: string };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

const topFolder = (path: string) => relative(SRC, path).split(sep)[0];

function imports(): Import[] {
  return sourceFiles(SRC).flatMap((path) => {
    const source = readFileSync(path, 'utf8');
    return [...source.matchAll(/from '(\.\.?\/[^']+)'/g)].map(([, spec]) => {
      const targetPath = resolve(dirname(path), spec);
      return { from: topFolder(path), file: relative(SRC, path), target: topFolder(targetPath), targetFile: relative(SRC, targetPath) };
    });
  });
}

describe('ranh giới module', () => {
  const all = imports();

  it('tìm thấy import để kiểm tra', () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it('module nghiệp vụ chỉ dùng API công khai của module nghiệp vụ khác', () => {
    const violations = all
      .filter((i) => FEATURES.includes(i.from) && FEATURES.includes(i.target) && i.from !== i.target)
      .filter((i) => !PUBLIC_API.test(i.targetFile))
      .map((i) => `${i.file} → ${i.targetFile}`);
    expect(violations).toEqual([]);
  });

  it('module tầng dưới không import ngược lên module dùng nó', () => {
    const violations = all
      .filter((i) => i.from in LOWER && i.target !== i.from && !LOWER[i.from].includes(i.target))
      .map((i) => `${i.file} → ${i.targetFile}`);
    expect(violations).toEqual([]);
  });
});

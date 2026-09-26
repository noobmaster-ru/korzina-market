import type { Plugin } from 'vite';

/**
 * Строки, по которым видно dev-мок Telegram в бандле: метка логов src/platform/dev-env.ts
 * и лог самого mockTelegramEnv из @tma.js/bridge (строки минификация не трогает).
 */
export const DEV_ONLY_MARKERS = ['[dev-env]', 'Environment was mocked by the mockTelegramEnv'];

/** Роняет прод-сборку, если в JS попал dev-код (§5.2: мок только в dev). */
export function forbidInBundle(markers: readonly string[] = DEV_ONLY_MARKERS): Plugin {
  return {
    name: 'tema:forbid-in-bundle',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') {
          continue;
        }
        const marker = markers.find((candidate) => file.code.includes(candidate));
        if (marker) {
          this.error(`${file.fileName}: в прод-бандл попал dev-код («${marker}»)`);
        }
      }
    },
  };
}

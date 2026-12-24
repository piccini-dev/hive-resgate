import { defineConfig } from '@playwright/test';
// Funções puras: sem login, navegador, servidor ou Supabase.
export default defineConfig({ testDir: './e2e', testMatch: /unit-(cv01|cv02|territory|visual-adjust|editor-snapshot|management|traffic-spec|traffic-wizard|meta-marketing|base-state|production-plan|distribution|identity-context|discovery|stock|visual-scene|caption-finish|editorial-intelligence|memoria)\.spec\.ts/, workers: 1, retries: 0, reporter: 'list' });

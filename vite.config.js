import { defineConfig } from 'vite';

// Relative base keeps asset URLs working at the domain root, under a GitHub
// Pages project path (https://<user>.github.io/bumper-bowl/) or any subfolder.
export default defineConfig({
  base: './',
});

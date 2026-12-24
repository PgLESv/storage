import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit({
		adapter: adapter(),
		csp: {
			// Books open in blob: iframes, which inherit this policy: scripts inside an EPUB do not run.
			directives: {
				'default-src': ['none'],
				'script-src': ['self'],
				'style-src': ['self', 'unsafe-inline', 'blob:'],
				'img-src': ['self', 'blob:', 'data:'],
				'media-src': ['self', 'blob:'],
				'font-src': ['self', 'blob:', 'data:'],
				'connect-src': ['self', 'blob:'],
				'frame-src': ['self', 'blob:'],
				'form-action': ['self'],
				'base-uri': ['none'],
				'frame-ancestors': ['self']
			}
		}
	})],
	optimizeDeps: { exclude: ['foliate-js'] }
});

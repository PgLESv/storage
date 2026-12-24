import type { LayoutServerLoad } from './$types';
export const load: LayoutServerLoad = ({ locals, cookies }) => ({ user: locals.user, theme: cookies.get('tema'), blur: !!cookies.get('desfoque'), list: !!cookies.get('lista') });

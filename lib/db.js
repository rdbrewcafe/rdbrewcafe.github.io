import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
import {SUPABASE_URL, SUPABASE_KEY} from '../config.js';
import {DEFAULT_MENU, DEFAULT_SETTINGS} from './data.js';
import {manilaDay, addDays} from './till.js';

export const connected = Boolean(SUPABASE_URL && SUPABASE_KEY);
export const supabase = connected
	? createClient(SUPABASE_URL, SUPABASE_KEY, {auth: {persistSession: true, autoRefreshToken: true}})
	: null;

// Everything the public page needs. Never throws: on failure it returns the printed-menu defaults.
export async function loadAll() {
	try {
		if (!supabase) throw new Error('not connected');
		const [s, m, g] = await Promise.all([
			supabase.from('status').select('*').eq('id', 1).maybeSingle(),
			supabase.from('menu_items').select('*'),
			supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
		]);
		if (s.error || m.error || g.error) throw s.error || m.error || g.error;
		const today = manilaDay();
		const w = await supabase.from('schedule').select('*').gte('day', today).lte('day', addDays(today, 6)).order('day');
		return {ok: true, status: s.data, menu: m.data?.length ? m.data : DEFAULT_MENU, settings: {...DEFAULT_SETTINGS, ...(g.data || {})}, week: w.error ? [] : w.data};
	} catch (err) {
		console.warn('rd.brew: using the built-in menu', err?.message || err);
		return {ok: false, status: null, menu: DEFAULT_MENU, settings: DEFAULT_SETTINGS, week: []};
	}
}

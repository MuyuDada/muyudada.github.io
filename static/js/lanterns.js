/**
 * 春节灯笼：春节期间默认显示，其余时间默认隐藏；页脚可手动开关。
 * 与 /jianjie/ 的 stores/lantern.ts 保持同一套策略与 localStorage key。
 */
(function () {
	'use strict';

	var STORAGE_KEY = 'muyu_lanterns_enabled';

	/** 历年春节（正月初一）日期，格式 YYYY-MM-DD，按需往后追加 */
	var SPRING_FESTIVALS = [
		'2027-02-06',
		'2028-01-26',
		'2029-02-13',
		'2030-02-03',
		'2031-01-23',
		'2032-02-11'
	];

	var LEAD_DAYS = 20;   // 春节前 20 天开始挂（腊月中旬）
	var TRAIL_DAYS = 16;  // 春节后 16 天收（正月十七）
	var DAY_MS = 86400000;

	/** 今天是否落在某个春节的挂灯笼窗口内 */
	function isInSpringSeason(now) {
		var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
		for (var i = 0; i < SPRING_FESTIVALS.length; i++) {
			var parts = SPRING_FESTIVALS[i].split('-');
			var festival = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
			if (today >= festival - LEAD_DAYS * DAY_MS && today <= festival + TRAIL_DAYS * DAY_MS) {
				return true;
			}
		}
		return false;
	}

	/** 用户没手动设过 → 跟随季节；设过 → 尊重手动选择 */
	function readEnabled() {
		var stored = null;
		try {
			stored = localStorage.getItem(STORAGE_KEY);
		} catch (error) { }
		if (stored === null) {
			return isInSpringSeason(new Date());
		}
		return stored === '1';
	}

	function writeEnabled(enabled) {
		try {
			localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
		} catch (error) { }
	}

	function init() {
		var box = document.getElementById('muyu-lanterns');
		var btn = document.getElementById('footer-lantern');
		if (!box || !btn) {
			return;
		}

		function apply(enabled) {
			box.hidden = !enabled;
			btn.classList.toggle('is-on', enabled);
			btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
			btn.title = enabled ? '关闭春节灯笼' : '打开春节灯笼';
		}

		apply(readEnabled());

		btn.addEventListener('click', function () {
			// 当前是隐藏状态 → 这次点击就是打开
			var next = box.hidden;
			writeEnabled(next);
			apply(next);
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();

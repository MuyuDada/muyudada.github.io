/* 简洁版主页人物视差背景移植；不触碰 body 背景，随机壁纸仍由主题变量负责。 */
(function () {
    "use strict";

    function initCharacterParallax() {
        var scene = document.getElementById("sence");
        if (!scene || typeof window.Parallax !== "function") return;

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        if (window.matchMedia("(pointer: coarse)").matches) return;

        new window.Parallax(scene, {
            relativeInput: true,
            clipRelativeInput: true,
            hoverOnly: true,
            scalarX: 8,
            scalarY: 6,
            frictionX: 0.08,
            frictionY: 0.08
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initCharacterParallax, { once: true });
    } else {
        initCharacterParallax();
    }
})();

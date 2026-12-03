// jsdom does not implement these browser features, which Monaco Editor reads while loading.
window.matchMedia ??= (media) => ({ matches: false, media, addEventListener: () => undefined, removeEventListener: () => undefined });
document.queryCommandSupported ??= () => false;

export const docsThemeKey = 'sketchify.docs.theme';

export const restoreDocsTheme = `try {
  const theme = localStorage.getItem(${JSON.stringify(docsThemeKey)});
  if (theme === 'light' || theme === 'dark') document.currentScript.parentElement.dataset.docsTheme = theme;
} catch {}`;

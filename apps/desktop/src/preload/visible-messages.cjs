/* global window, document, MutationObserver, IntersectionObserver */
// WhatsApp recycles rows while scrolling. Track mounted nodes separately from visible work.
window.biraVisibleMessages = function(selector, changed, attributes) {
  const mounted = new Set(), visible = new Set();
  const outsideHistory = '#pane-side, #main > footer';
  function visit(node, callback) {
    if (node.nodeType !== 1) return;
    if (node.matches(selector)) callback(node);
    node.querySelectorAll(selector).forEach(callback);
  }
  const viewport = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting && mounted.has(entry.target)) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    changed();
  });
  const mount = node => {
    if (!mounted.has(node) && node.closest('#main') && !node.closest(outsideHistory)) {
      mounted.add(node);
      viewport.observe(node);
    }
  };
  const mutations = new MutationObserver(records => {
    let refresh = false;
    function unmount(node) {
      if (!mounted.has(node)) return;
      mounted.delete(node); visible.delete(node); viewport.unobserve(node);
    }
    for (const record of records) {
      const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!el || el.closest(outsideHistory) || el.closest('[data-bira-translation],[data-bira-transcript]')) continue;
      for (const node of record.addedNodes) visit(node, mount);
      for (const node of record.removedNodes) if (!node.isConnected || !node.parentElement?.closest('#main') || node.parentElement.closest(outsideHistory)) visit(node, unmount);
      if (record.type === 'attributes') {
        if (el.matches(selector)) mount(el); else unmount(el);
      }
      if (visible.has(el.closest(selector))) refresh = true;
    }
    if (refresh) changed();
  });
  mutations.observe(document.documentElement, {subtree:true, childList:true, characterData:true,
    attributes:true, attributeFilter:attributes});
  document.querySelectorAll('#main ' + selector).forEach(mount);
  return { rows:() => Array.from(visible), close() {
    mutations.disconnect(); viewport.disconnect(); mounted.clear(); visible.clear();
  }};
};

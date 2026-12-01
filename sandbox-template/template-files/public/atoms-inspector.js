(function () {
  if (typeof window === 'undefined' || window.__ATOMS_INSPECTOR_INITIALIZED__) return;
  window.__ATOMS_INSPECTOR_INITIALIZED__ = true;

  var inspectMode = false;
  var hoverOverlay = null;
  var hoverLabel = null;
  var selectedOverlay = null;

  function safePostToParent(type, payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ source: 'atoms-inspector', type: type, payload: payload }, '*');
      }
    } catch (_err) {
      // Ignore postMessage failures
    }
  }

  function safeSerializeArg(val, depth) {
    if (depth === void 0) depth = 0;
    if (val === null) return 'null';
    if (val === undefined) return 'undefined';
    if (typeof val === 'string') return val;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (val instanceof Error) return val.stack || val.message || String(val);
    if (depth > 2) return '[Object]';
    try {
      var seen = [];
      return JSON.stringify(val, function (_k, v) {
        if (typeof v === 'object' && v !== null) {
          if (seen.indexOf(v) !== -1) return '[Circular]';
          seen.push(v);
        }
        return v;
      });
    } catch (_e) {
      return String(val);
    }
  }

  // 1. Intercept console.*
  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    var orig = console[level];
    if (typeof orig !== 'function') return;
    console[level] = function () {
      var args = Array.prototype.slice.call(arguments);
      safePostToParent('ATOMS_CONSOLE_LOG', {
        level: level,
        args: args.map(function (a) {
          return safeSerializeArg(a, 0);
        }),
        timestamp: Date.now(),
      });
      return orig.apply(console, args);
    };
  });

  // 2. Capture runtime errors (capture phase catches script/module load errors)
  window.addEventListener(
    'error',
    function (event) {
      var target = event && event.target;
      if (target && target !== window && target.tagName) {
        safePostToParent('ATOMS_RUNTIME_ERROR', {
          message: 'Failed to load resource: ' + (target.src || target.href || target.tagName),
          source: 'runtime',
        });
        return;
      }
      safePostToParent('ATOMS_RUNTIME_ERROR', {
        message: (event && event.message) || 'Unknown runtime error',
        stack: event && event.error && event.error.stack ? String(event.error.stack) : undefined,
        source: 'runtime',
      });
    },
    true
  );

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    safePostToParent('ATOMS_RUNTIME_ERROR', {
      message: reason instanceof Error ? reason.message : safeSerializeArg(reason, 0),
      stack: reason instanceof Error ? reason.stack : undefined,
      source: 'runtime',
    });
  });

  // 3. Observe Vite compile error overlay (<vite-error-overlay>)
  function checkViteErrorOverlay(node) {
    if (!node || node.tagName !== 'VITE-ERROR-OVERLAY') return;
    try {
      var shadow = node.shadowRoot;
      var text = shadow ? shadow.textContent || '' : node.textContent || '';
      var trimmed = text.trim();
      if (trimmed) {
        safePostToParent('ATOMS_RUNTIME_ERROR', {
          message: trimmed.slice(0, 600),
          stack: trimmed,
          source: 'vite-compile',
        });
      }
    } catch (_e) {
      // ignore
    }
  }

  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          checkViteErrorOverlay(added[j]);
        }
      }
    });
    var startObserving = function () {
      if (document.body) {
        observer.observe(document.body, { childList: true });
      }
    };
    if (document.body) startObserving();
    else document.addEventListener('DOMContentLoaded', startObserving);
  }

  // 4. Sync route changes
  function notifyRoute() {
    safePostToParent('ATOMS_ROUTE_CHANGE', {
      path: window.location.pathname + window.location.search + window.location.hash,
    });
  }

  ['pushState', 'replaceState'].forEach(function (method) {
    var orig = history[method];
    if (typeof orig !== 'function') return;
    history[method] = function () {
      var res = orig.apply(history, arguments);
      notifyRoute();
      return res;
    };
  });
  window.addEventListener('popstate', notifyRoute);
  window.addEventListener('hashchange', notifyRoute);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyRoute);
  } else {
    notifyRoute();
  }

  // 5. Visual Inspect Mode helpers
  function ensureOverlays() {
    if (!document.body) return false;
    if (!hoverOverlay) {
      hoverOverlay = document.createElement('div');
      hoverOverlay.setAttribute('data-atoms-inspector', 'true');
      hoverOverlay.style.cssText =
        'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #3b82f6;background:rgba(59,130,246,0.12);border-radius:4px;display:none;transition:all 60ms ease;';
      hoverLabel = document.createElement('div');
      hoverLabel.style.cssText =
        'position:absolute;top:-22px;left:0;background:#3b82f6;color:#fff;font:11px/16px monospace;padding:2px 6px;border-radius:3px;white-space:nowrap;';
      hoverOverlay.appendChild(hoverLabel);
      document.body.appendChild(hoverOverlay);
    }
    if (!selectedOverlay) {
      selectedOverlay = document.createElement('div');
      selectedOverlay.setAttribute('data-atoms-inspector', 'true');
      selectedOverlay.style.cssText =
        'position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #60a5fa;background:rgba(96,165,250,0.08);border-radius:4px;display:none;';
      document.body.appendChild(selectedOverlay);
    }
    return true;
  }

  function hideInspectOverlays() {
    if (hoverOverlay) hoverOverlay.style.display = 'none';
    if (selectedOverlay) selectedOverlay.style.display = 'none';
  }

  function getDomPath(el) {
    var parts = [];
    var curr = el;
    while (curr && curr.nodeType === 1 && curr !== document.body) {
      var selector = curr.tagName.toLowerCase();
      if (curr.id) {
        selector += '#' + curr.id;
        parts.unshift(selector);
        break;
      }
      var parent = curr.parentElement;
      if (parent) {
        var siblings = Array.prototype.filter.call(parent.children, function (c) {
          return c.tagName === curr.tagName;
        });
        if (siblings.length > 1) {
          var idx = siblings.indexOf(curr) + 1;
          selector += ':nth-of-type(' + idx + ')';
        }
      }
      parts.unshift(selector);
      curr = parent;
    }
    return parts.join(' > ');
  }

  function getReactSource(el) {
    try {
      var keys = Object.keys(el);
      var fiberKey = null;
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf('__reactFiber$') === 0) {
          fiberKey = keys[i];
          break;
        }
      }
      if (!fiberKey) return {};
      var fiber = el[fiberKey];
      while (fiber) {
        if (fiber._debugSource && fiber._debugSource.fileName) {
          return {
            sourceFile: String(fiber._debugSource.fileName),
            sourceLine: Number(fiber._debugSource.lineNumber || 0) || undefined,
          };
        }
        fiber = fiber.return;
      }
    } catch (_e) {
      // ignore
    }
    return {};
  }

  document.addEventListener(
    'mousemove',
    function (e) {
      if (!inspectMode || !ensureOverlays()) return;
      var target = e.target;
      if (!target || target === document.documentElement || target === document.body) return;
      if (target.closest && target.closest('[data-atoms-inspector="true"]')) return;
      var rect = target.getBoundingClientRect();
      hoverOverlay.style.display = 'block';
      hoverOverlay.style.top = rect.top + 'px';
      hoverOverlay.style.left = rect.left + 'px';
      hoverOverlay.style.width = rect.width + 'px';
      hoverOverlay.style.height = rect.height + 'px';
      hoverLabel.textContent = '<' + target.tagName.toLowerCase() + '>';
    },
    true
  );

  document.addEventListener(
    'click',
    function (e) {
      if (!inspectMode) return;
      var target = e.target;
      if (!target || (target.closest && target.closest('[data-atoms-inspector="true"]'))) return;
      e.preventDefault();
      e.stopPropagation();

      if (ensureOverlays()) {
        var rect = target.getBoundingClientRect();
        selectedOverlay.style.display = 'block';
        selectedOverlay.style.top = rect.top + 'px';
        selectedOverlay.style.left = rect.left + 'px';
        selectedOverlay.style.width = rect.width + 'px';
        selectedOverlay.style.height = rect.height + 'px';
      }

      var sourceInfo = getReactSource(target);
      safePostToParent('ATOMS_ELEMENT_SELECTED', {
        tagName: target.tagName.toLowerCase(),
        textSnippet: (target.innerText || target.textContent || '').trim().slice(0, 120),
        className: typeof target.className === 'string' ? target.className : '',
        domPath: getDomPath(target),
        sourceFile: sourceInfo.sourceFile,
        sourceLine: sourceInfo.sourceLine,
      });
    },
    true
  );

  // 6. Listen to parent workspace commands
  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'ATOMS_SET_INSPECT_MODE') {
      inspectMode = Boolean(data.enabled);
      if (!inspectMode) hideInspectOverlays();
    } else if (data.type === 'ATOMS_PREVIEW_THEME' && data.paletteVars) {
      var root = document.documentElement;
      var vars = data.paletteVars;
      Object.keys(vars).forEach(function (key) {
        root.style.setProperty(key, vars[key]);
      });
      if (data.radius) {
        root.style.setProperty('--radius', data.radius);
      }
    } else if (data.type === 'ATOMS_NAVIGATE' && typeof data.path === 'string') {
      history.pushState({}, '', data.path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      notifyRoute();
    } else if (data.type === 'ATOMS_RELOAD') {
      window.location.reload();
    }
  });
})();

import { t } from './i18n.js';

export class MetadataTreeView {
  constructor(container) {
    this.container = container;
    this.treeData = [];
    this.searchQuery = '';
    this.expandedIds = new Set();
  }

  setData(treeData) {
    this.treeData = Array.isArray(treeData) ? treeData : [];
    this.expandedIds.clear();
    this._collectDefaults(this.treeData);
    this.render();
  }

  clear() {
    this.treeData = [];
    this.expandedIds.clear();
    this.render();
  }

  setSearchQuery(query) {
    this.searchQuery = String(query || '').trim().toLowerCase();
    this.render();
  }

  expandAll() {
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.children && n.children.length > 0) {
          this.expandedIds.add(n.id);
          walk(n.children);
        }
      }
    };
    walk(this.treeData);
    this.render();
  }

  collapseAll() {
    this.expandedIds.clear();
    this.render();
  }

  _collectDefaults(nodes) {
    for (const n of nodes) {
      if (n.defaultExpanded) this.expandedIds.add(n.id);
      if (n.children) this._collectDefaults(n.children);
    }
  }

  _getLabel(node) {
    return node.labelKey ? t(node.labelKey) : (node.label || '');
  }

  _filterNodes(nodes, query) {
    if (!query) return nodes;
    const result = [];
    for (const node of nodes) {
      const label = this._getLabel(node).toLowerCase();
      const value = String(node.value || '').toLowerCase();
      const selfMatches = label.includes(query) || value.includes(query);

      if (node.children && node.children.length > 0) {
        const filteredChildren = selfMatches ? node.children : this._filterNodes(node.children, query);
        if (selfMatches || filteredChildren.length > 0) {
          result.push({ ...node, children: filteredChildren });
        }
      } else if (selfMatches) {
        result.push(node);
      }
    }
    return result;
  }

  render() {
    this.container.innerHTML = '';

    if (this.treeData.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'object-list-empty';
      empty.textContent = t('meta.empty');
      this.container.appendChild(empty);
      return;
    }

    const visibleNodes = this._filterNodes(this.treeData, this.searchQuery);
    if (visibleNodes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'object-list-empty';
      empty.textContent = t('meta.noMatch');
      this.container.appendChild(empty);
      return;
    }

    const rootList = document.createElement('ul');
    rootList.className = 'tree-root';
    this._renderBranch(visibleNodes, rootList, 0);
    this.container.appendChild(rootList);
  }

  _renderBranch(nodes, parentEl, depth) {
    const forceExpand = Boolean(this.searchQuery);

    for (const node of nodes) {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isExpanded = hasChildren && (forceExpand || this.expandedIds.has(node.id));

      const li = document.createElement('li');
      li.className = 'tree-node';
      li.dataset.depth = String(depth);

      const row = document.createElement('div');
      row.className = hasChildren ? 'tree-row tree-branch-row' : 'tree-row tree-leaf-row';

      if (hasChildren) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'tree-toggle';
        toggle.textContent = isExpanded ? '▾' : '▸';
        toggle.setAttribute('aria-expanded', String(isExpanded));
        row.appendChild(toggle);

        row.addEventListener('click', () => {
          if (this.expandedIds.has(node.id)) {
            this.expandedIds.delete(node.id);
          } else {
            this.expandedIds.add(node.id);
          }
          this.render();
        });
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'tree-leaf-dot';
        spacer.textContent = '▪';
        row.appendChild(spacer);
      }

      if (node.swatchColor) {
        const swatch = document.createElement('span');
        swatch.className = 'color-swatch';
        swatch.style.backgroundColor = node.swatchColor;
        row.appendChild(swatch);
      }

      const labelEl = document.createElement('span');
      labelEl.className = hasChildren ? 'tree-branch-label' : 'tree-leaf-key mono';
      labelEl.textContent = this._getLabel(node);
      labelEl.title = labelEl.textContent;
      row.appendChild(labelEl);

      if (node.badge !== undefined) {
        const badge = document.createElement('span');
        badge.className = 'tree-badge mono';
        badge.textContent = node.badge;
        row.appendChild(badge);
      }

      if (node.value !== undefined && node.value !== '') {
        const valEl = document.createElement('span');
        valEl.className = 'tree-leaf-val mono';
        valEl.textContent = String(node.value);
        valEl.title = String(node.value);
        row.appendChild(valEl);
      }

      li.appendChild(row);

      if (hasChildren && isExpanded) {
        const childUl = document.createElement('ul');
        childUl.className = 'tree-children';
        this._renderBranch(node.children, childUl, depth + 1);
        li.appendChild(childUl);
      }

      parentEl.appendChild(li);
    }
  }
}

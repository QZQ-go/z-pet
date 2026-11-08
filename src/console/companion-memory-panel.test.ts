// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { mountCompanionMemoryPanel } from './companion-memory-panel';
import { createPetTraitsDraftFromPersona, renderPetTraitsPanel } from './persona';
import { createEmptyPetAiPersona } from '../ai/pet-ai-persona';
import type { CompanionMemorySnapshot, CompanionMemoryClient } from '../assistant/companion-memory';
const flush = async () => { for (let i=0;i<15;i++) await Promise.resolve(); };
const make = (content='', revision=1): CompanionMemorySnapshot => ({suiteId:'a',content,revision,lastChangeId:`c${revision}`,canUndo:revision>1,used:Array.from(content).length,limit:4000,initialized:true});
function setup(client?: CompanionMemoryClient | null) {
  const root=document.createElement('div');root.innerHTML=renderPetTraitsPanel({traitsDraft:createPetTraitsDraftFromPersona(createEmptyPetAiPersona())});
  let suite='a';const dispose=mountCompanionMemoryPanel(root,'a',()=>suite,client);
  const input=root.querySelector('textarea[data-traits-setting="memorySummary"]') as HTMLTextAreaElement;
  const click=(selector:string)=>(root.querySelector(selector) as HTMLButtonElement).click();
  const type=(body:string)=>{input.value=body;input.dispatchEvent(new Event('input'));};
  return {root,input,dispose,click,type,switchSuite:()=>{suite='b';}};
}
describe('private memory editor',()=>{
  it('serializes writes and preserves in-flight keystrokes, including Markdown and Unicode',async()=>{
    let resolve!: (value:CompanionMemorySnapshot)=>void;
    const client={read:vi.fn(async()=>make()),write:vi.fn().mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockImplementationOnce(async ({content})=>make(content,3)),undo:vi.fn()};
    const ui=setup(client);await flush();ui.click('[data-traits-edit-field="memorySummary"]');await flush();
    ui.type('# 约定\n\n- 茶🍵');ui.type('# 约定\n\n- 茶🍵和书');expect(client.write).toHaveBeenCalledTimes(1);
    resolve(make('# 约定\n\n- 茶🍵',2));await flush();
    expect(client.write).toHaveBeenLastCalledWith({suiteId:'a',content:'# 约定\n\n- 茶🍵和书',expectedRevision:2});
    expect(ui.input.value).toBe('# 约定\n\n- 茶🍵和书');ui.dispose();
  });
  it('waits for IME and rejects 4001 code points without truncating the draft',async()=>{
    const client={read:vi.fn(async()=>make()),write:vi.fn(async({content})=>make(content,2)),undo:vi.fn()};const ui=setup(client);await flush();
    ui.input.dispatchEvent(new Event('compositionstart'));ui.type('🍵'.repeat(4000));expect(client.write).not.toHaveBeenCalled();
    ui.input.dispatchEvent(new Event('compositionend'));await flush();expect(client.write).toHaveBeenCalledTimes(1);
    ui.type('🍵'.repeat(4001));await flush();expect(client.write).toHaveBeenCalledTimes(1);expect(ui.input.value.length).toBe(8002);ui.dispose();
  });
  it('preserves a conflicting draft and shows latest content only on request',async()=>{
    const client={read:vi.fn(async()=>make('旧内容')),write:vi.fn(async()=>{throw new Error('conflict');}),undo:vi.fn()};const ui=setup(client);await flush();
    ui.type('我的草稿');await flush();expect(ui.input.value).toBe('我的草稿');expect(ui.root.querySelector('[data-traits-field-error]')?.textContent).toBe('');
    client.read.mockResolvedValue(make('工具保存的新内容',2));ui.click('[data-memory-latest]');await flush();
    expect(ui.input.value).toBe('我的草稿');expect(ui.root.querySelector('[data-memory-latest-content]')?.textContent).toBe('工具保存的新内容');
    ui.click('[data-memory-use-latest]');expect(ui.input.value).toBe('工具保存的新内容');expect(client.write).toHaveBeenCalledTimes(1);ui.dispose();
  });
  it('uses current revision and change id for undo, and discards late results after switching',async()=>{
    let resolve!: (value:CompanionMemorySnapshot)=>void;
    const client={read:vi.fn(async()=>make('现行内容',2)),write:vi.fn(),undo:vi.fn(()=>new Promise<CompanionMemorySnapshot>(r=>{resolve=r;}))};const ui=setup(client);await flush();ui.click('[data-traits-edit-field="memorySummary"]');await flush();expect(ui.input.disabled).toBe(false);ui.click('[data-memory-undo]');
    expect(client.undo).toHaveBeenCalledWith({suiteId:'a',expectedRevision:2,lastChangeId:'c2'});
    expect(ui.input.disabled).toBe(true);
    ui.switchSuite();resolve(make('之前内容',3));await flush();expect(ui.input.value).toBe('现行内容');ui.dispose();
  });
  it('keeps a failed read visible and browser-only editing disabled',async()=>{
    const ui=setup(null);await flush();expect((ui.root.querySelector('[data-traits-edit-field="memorySummary"]') as HTMLButtonElement).disabled).toBe(true);expect(ui.root.querySelector('[data-memory-status]')?.textContent).toContain('桌面应用');ui.dispose();
    const failed=setup({read:vi.fn(async()=>{throw Error('disk');}),write:vi.fn(),undo:vi.fn()});await flush();expect(failed.root.querySelector('[data-traits-field-error="memorySummary"]')?.textContent).toContain('读取失败');failed.dispose();
  });
});

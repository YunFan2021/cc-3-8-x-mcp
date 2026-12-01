'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const { parseWindowsPreviewConnections, countPreviewConnections, assertNoDebugSession } = require('../src/editor-control');
const { findEditorProcessByProject, spawnLockPath } = require('../src/editor-control');

test('Windows 未注册的编辑器按完整路径识别；进程信息不全或查询失败时停止启动', { skip: process.platform !== 'win32' }, t => {
    const query = t.mock.method(cp, 'execFileSync');
    const project = 'C:\\Two Games\\麻将';
    const row = (pid, cmd) => ({ ProcessId: pid, CommandLine: cmd });
    const helper = row(12, 'Creator --type=renderer --project="C:\\Two Games\\麻将"');
    const other = row(13, 'Creator --project "C:\\Two Games\\麻将2"');
    const target = row(14, 'Creator --project="c:/two games/麻将/" --nologin');
    assert.equal(spawnLockPath(project), spawnLockPath('c:/two games/麻将/'));
    query.mock.mockImplementation(() => JSON.stringify([helper, other, target]));
    assert.equal(findEditorProcessByProject(project), 14);
    query.mock.mockImplementation(() => JSON.stringify([helper, other]));
    assert.equal(findEditorProcessByProject(project), 0);
    query.mock.mockImplementation(() => JSON.stringify([row(14, null)]));
    assert.throws(() => findEditorProcessByProject(project), /无法确认/);
    query.mock.mockImplementation(() => { throw new Error('CIM denied'); });
    assert.throws(() => findEditorProcessByProject(project), /CIM denied/);
});

test('未注册项目的 restart 原样报告目标缺失，不调用冷启动', async t => {
    const fs = require('node:fs');
    t.mock.method(fs, 'existsSync', () => false);
    const lock = t.mock.method(fs, 'mkdirSync', () => { throw new Error('unexpected lock'); });
    const spawn = t.mock.method(cp, 'spawn', () => { throw new Error('unexpected launch'); });
    await assert.rejects(require('../src/editor-control').handleEditorToolCall('editor_restart', { projectPath: process.cwd() }), /没有 projectPath=/);
    assert.equal(lock.mock.callCount(), 0);
    assert.equal(spawn.mock.callCount(), 0);
});

test('Windows 只统计本地预览端口、所属进程和 ESTABLISHED，支持 IPv4/IPv6', () => {
    const output = [
        'TCP 0.0.0.0:7456 0.0.0.0:0 LISTENING 5904',
        'TCP 127.0.0.1:7456 127.0.0.1:4000 ESTABLISHED 5904',
        'TCP [::1]:7456 [::1]:4001 ESTABLISHED 5904',
        'TCP 127.0.0.1:7456 127.0.0.1:4002 TIME_WAIT 5904',
        'TCP 127.0.0.1:7456 127.0.0.1:4003 ESTABLISHED 12336',
        'TCP 127.0.0.1:17456 127.0.0.1:4004 ESTABLISHED 5904',
        'TCP 127.0.0.1:4005 127.0.0.1:7456 ESTABLISHED 5904',
        'UDP 0.0.0.0:7456 *:* 5904',
    ].join('\r\n');
    assert.equal(parseWindowsPreviewConnections(output, 5904, 7456), 2);
    assert.equal(parseWindowsPreviewConnections('', 5904, 7456), 0);
});

test('Windows 查询失败时拒绝编辑器操作，不静默放行', { skip: process.platform !== 'win32' }, () => {
    const original = cp.execFileSync;
    try {
        cp.execFileSync = () => { throw new Error('netstat unavailable'); };
        assert.throws(() => countPreviewConnections(process.pid, 7456), /无法核对 Windows 预览连接/);
        assert.throws(() => assertNoDebugSession('editor_restart', {
            pid: process.pid, projectPath: '/no/such/project',
        }, false), /无法核对 Windows 预览连接/);
    } finally {
        cp.execFileSync = original;
    }
});

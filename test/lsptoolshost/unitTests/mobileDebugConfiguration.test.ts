/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, jest, test } from '@jest/globals';
import * as path from 'path';
import * as vscode from 'vscode';
import { BaseVsDbgConfigurationProvider } from '../../../src/shared/configurationProvider';
import { PlatformInformation } from '../../../src/shared/platform';

jest.mock('vscode', () => {
    const { getFakeVsCode, getNullChannel } = jest.requireActual<typeof import('../../fakes')>('../../fakes');
    const fake = getFakeVsCode();
    return {
        ...fake,
        window: { ...fake.window, createOutputChannel: jest.fn(getNullChannel) },
        env: { remoteName: undefined, uiKind: 1 },
        UIKind: { Desktop: 1, Web: 2 },
    };
});

describe('Mobile debug configuration', () => {
    const outputChannel: vscode.OutputChannel = {
        name: 'test',
        append: jest.fn(),
        appendLine: jest.fn(),
        replace: jest.fn(),
        clear: jest.fn(),
        show: jest.fn(),
        hide: jest.fn(),
        dispose: jest.fn(),
    };
    const provider = new BaseVsDbgConfigurationProvider(new PlatformInformation('win32', 'x86_64'), outputChannel);

    test('preserves an explicit Android Universal DBI adapter payload', async () => {
        // The validator checks path syntax, not the contents of a deployment.
        const assetsPath = path.resolve('test', 'matched-concord-deployment');
        const mobileOptions = {
            ip: '127.0.0.1',
            port: 4711,
            platform: 'android',
            isServer: false,
            assetsPath,
            useUniversalDbi: true,
            sessionId: '0x1234',
            requiredCapabilities: '0x107',
            requestedCapabilities: '0x430',
            maxPayload: 4 * 1024 * 1024,
            authenticationToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        };
        const configuration: vscode.DebugConfiguration = {
            name: 'Android Universal DBI',
            type: 'coreclr_mobile',
            request: 'launch',
            program: path.resolve('test', 'App.dll'),
            cwd: path.resolve('test'),
            coreClrMobileDebuggerOptions: mobileOptions,
        };

        const resolved = await provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, configuration);

        expect(resolved?.coreClrMobileDebuggerOptions).toBe(mobileOptions);
        expect(resolved?.coreClrMobileDebuggerOptions).toEqual({
            ip: '127.0.0.1',
            port: 4711,
            platform: 'android',
            isServer: false,
            assetsPath,
            useUniversalDbi: true,
            sessionId: '0x1234',
            requiredCapabilities: '0x107',
            requestedCapabilities: '0x430',
            maxPayload: 4 * 1024 * 1024,
            authenticationToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        });
        expect(resolved?.debugServer).toBeUndefined();
    });

    test('rejects attach before opening a host process picker', async () => {
        await expect(
            provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, {
                name: 'Unsupported Android attach',
                type: 'coreclr_mobile',
                request: 'attach',
            })
        ).rejects.toThrow("The 'coreclr_mobile' debugger requires a launch request.");
    });

    test('preserves uint64 precision and valid numeric boundaries without mutating options', async () => {
        const mobileOptions = Object.freeze({
            ip: '127.0.0.1',
            port: 65535,
            platform: 'x64;android',
            isServer: false,
            assetsPath: __dirname,
            useUniversalDbi: true,
            sessionId: '18446744073709551615',
            requiredCapabilities: '0xFFFFFFFFFFFFFFFF',
            requestedCapabilities: '18446744073709551615',
            maxPayload: 0xffffffff,
            authenticationToken: 'ab'.repeat(32),
        });

        const resolved = await provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, {
            name: 'Android uint64 boundaries',
            type: 'coreclr_mobile',
            request: 'launch',
            coreClrMobileDebuggerOptions: mobileOptions,
        });

        expect(resolved?.coreClrMobileDebuggerOptions).toBe(mobileOptions);
        expect(resolved?.coreClrMobileDebuggerOptions.sessionId).toBe('18446744073709551615');
        expect(resolved?.coreClrMobileDebuggerOptions.requestedCapabilities).toBe('18446744073709551615');
    });

    test.each([
        ['port', 65536],
        ['port', 1.5],
        ['port', '4711'],
        ['sessionId', 1],
        ['sessionId', '18446744073709551616'],
        ['requestedCapabilities', undefined],
        ['requestedCapabilities', '0x10000000000000000'],
        ['maxPayload', 0x100000000],
        ['maxPayload', 1.5],
        ['useUniversalDbi', 'true'],
    ])('rejects invalid %s value %s', async (name, value) => {
        await expect(
            provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, {
                name: 'Invalid Android option',
                type: 'coreclr_mobile',
                request: 'launch',
                coreClrMobileDebuggerOptions: {
                    ip: '127.0.0.1',
                    port: 4711,
                    platform: 'android',
                    isServer: false,
                    assetsPath: __dirname,
                    useUniversalDbi: true,
                    sessionId: '1',
                    requiredCapabilities: '0x107',
                    requestedCapabilities: '0',
                    maxPayload: 4194304,
                    authenticationToken: 'ab'.repeat(32),
                    [name]: value,
                },
            })
        ).rejects.toThrow(`coreClrMobileDebuggerOptions.${name}`);
    });

    test.each([
        ['missing options', undefined],
        [
            'non-loopback address',
            { ip: '10.0.0.1', port: 4711, platform: 'android', isServer: false, assetsPath: __dirname },
        ],
        ['invalid port', { ip: '127.0.0.1', port: 0, platform: 'android', isServer: false, assetsPath: __dirname }],
        [
            'non-Android platform',
            { ip: '127.0.0.1', port: 4711, platform: 'browser', isServer: false, assetsPath: __dirname },
        ],
        ['missing server mode', { ip: '127.0.0.1', port: 4711, platform: 'android', assetsPath: __dirname }],
        [
            'relative assets path',
            { ip: '127.0.0.1', port: 4711, platform: 'android', isServer: false, assetsPath: 'assets' },
        ],
        [
            'zero session ID',
            {
                ip: '127.0.0.1',
                port: 4711,
                platform: 'android',
                isServer: false,
                assetsPath: __dirname,
                useUniversalDbi: true,
                sessionId: '0',
                requiredCapabilities: '0x107',
                requestedCapabilities: '0x430',
                maxPayload: 4194304,
                authenticationToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            },
        ],
        [
            'missing required capabilities',
            {
                ip: '127.0.0.1',
                port: 4711,
                platform: 'android',
                isServer: false,
                assetsPath: __dirname,
                useUniversalDbi: true,
                sessionId: '1',
                requiredCapabilities: '0x7',
                requestedCapabilities: '0x430',
                maxPayload: 4194304,
                authenticationToken: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            },
        ],
        [
            'invalid authentication token',
            {
                ip: '127.0.0.1',
                port: 4711,
                platform: 'android',
                isServer: false,
                assetsPath: __dirname,
                useUniversalDbi: true,
                sessionId: '1',
                requiredCapabilities: '0x107',
                requestedCapabilities: '0x430',
                maxPayload: 4194304,
                authenticationToken: '0'.repeat(64),
            },
        ],
    ])('rejects a malformed mobile configuration with %s', async (_description, coreClrMobileDebuggerOptions) => {
        await expect(
            provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, {
                name: 'Invalid Android Universal DBI',
                type: 'coreclr_mobile',
                request: 'launch',
                coreClrMobileDebuggerOptions,
            })
        ).rejects.toThrow();
    });

    test('does not reinterpret legacy remote or browser configurations as mobile', async () => {
        const pipeTransport = {
            pipeProgram: 'ssh',
            pipeArgs: ['remote-host'],
            debuggerPath: '~/vsdbg/vsdbg',
        };
        const legacyConfiguration: vscode.DebugConfiguration = {
            name: 'Legacy remote target',
            type: 'coreclr',
            request: 'launch',
            program: '/app/App.dll',
            cwd: '/app',
            pipeTransport,
        };
        const monoDebuggerOptions = {
            platform: 'browser',
            assetsPath: 'C:\\test\\wwwroot\\_framework',
        };
        const legacyMobileOptions = {
            ip: '127.0.0.1',
            port: 4711,
            platform: 'android',
            isServer: false,
            assetsPath: __dirname,
            useUniversalDbi: false,
        };
        const legacyMobileConfiguration: vscode.DebugConfiguration = {
            name: 'Legacy mobile target',
            type: 'coreclr_mobile',
            request: 'launch',
            coreClrMobileDebuggerOptions: legacyMobileOptions,
        };
        const browserConfiguration: vscode.DebugConfiguration = {
            name: 'Browser WASM',
            type: 'monovsdbg_wasm',
            request: 'launch',
            program: 'C:\\test\\App.dll',
            cwd: 'C:\\test',
            monoDebuggerOptions,
        };

        const resolvedLegacy = await provider.resolveDebugConfigurationWithSubstitutedVariables(
            undefined,
            legacyConfiguration
        );
        const resolvedBrowser = await provider.resolveDebugConfigurationWithSubstitutedVariables(
            undefined,
            browserConfiguration
        );
        const resolvedLegacyMobile = await provider.resolveDebugConfigurationWithSubstitutedVariables(
            undefined,
            legacyMobileConfiguration
        );

        expect(resolvedLegacy?.pipeTransport).toBe(pipeTransport);
        expect(resolvedLegacy?.coreClrMobileDebuggerOptions).toBeUndefined();
        expect(resolvedBrowser?.monoDebuggerOptions).toBe(monoDebuggerOptions);
        expect(resolvedBrowser?.coreClrMobileDebuggerOptions).toBeUndefined();
        expect(resolvedLegacyMobile?.coreClrMobileDebuggerOptions).toBe(legacyMobileOptions);
    });
});

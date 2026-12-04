import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../src/login/login.css',import.meta.url),'utf8');
const src=readFileSync(new URL('../src/login/main.tsx',import.meta.url),'utf8');
test('login primary uses same Inter 12.5px 500 typography as Microsoft SSO',()=>{
 assert.match(css,/#login-view \.react-login-corporate,#login-view \.react-login-primary \{\s*height:44px;border-radius:9px;font-size:12.5px/);
 assert.match(css,/#login-view \.react-login-primary\{[^}]*font-family:Inter,system-ui,sans-serif;font-size:12.5px;font-weight:500;/);
 assert.match(css,/#login-view \.react-login-primary\{[^}]*line-height:1;letter-spacing:normal;/);
 assert.match(src,/>Continuar<\/button>/);
});
test('institutional landing uses Inter and a non-italic copper highlight',()=>{
 const active=css.slice(css.indexOf('LANDING_INSTITUTIONAL_20261203'));
 assert.match(active,/font:650 clamp\(34px,3\.2vw,52px\)\/1\.02 Inter/);
 assert.match(active,/\.mb-landing-highlight \{\s*display:block;font:inherit;letter-spacing:inherit;color:#a9684a/);
 assert.match(active,/\.react-login-brand>span \{\s*font:600 16px\/1\.2 Inter/);
 assert.match(active,/\.react-login-access h1 \{ font-size:34px; \}/);
 assert.doesNotMatch(active,/Georgia|Times New Roman|font:italic/);
 assert.match(src,/className="mb-landing-highlight"/);
});

test('institutional landing has no decorative outer frame',()=>{
 const active=css.slice(css.indexOf('LANDING_INSTITUTIONAL_20261203'));
 assert.match(active,/\.mb-landing-frame \{[^}]*background:transparent;border:0;border-radius:0;\s*box-shadow:none;/);
 assert.match(active,/\.react-login-view\.mb-landing \{[^}]*background:#f8f6f2/);
});

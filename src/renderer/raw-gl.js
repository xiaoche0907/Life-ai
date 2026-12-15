



'use strict';
(function (root) {
  const RD = root.RawDevelop;
  function create() {
    if (!RD) return null;
    let canvas;
    try { canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(4, 4) : document.createElement('canvas'); } catch (e) { return null; }
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < RD.N_PRE) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('着色器编译失败：' + gl.getShaderInfoLog(s)); return s; };
    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, RD.GL_VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, RD.GL_FRAG));
      gl.bindAttribLocation(prog, 0, 'aPos'); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('着色器链接失败：' + gl.getProgramInfoLog(prog));
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
    gl.useProgram(prog);
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = {}; for (const n of ['uLin', 'uLut', 'uIcc', 'uWb', 'uM', 'uS2P', 'uP2S', 'uEv', 'uVg', 'uHdr', 'uSat', 'uBri', 'uCon', 'uPro', 'uFast', 'uIccOn', 'uIccN', 'uIccCmax', 'uIccG', 'uDisp', 'uIdent', 'uRect', 'uSize', 'uCeOn', 'uCe']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.uLin, 0); gl.uniform1i(U.uLut, 1); gl.uniform1i(U.uIcc, 2);
    gl.uniformMatrix3fv(U.uS2P, false, RD.colMajor(RD.S2P)); gl.uniformMatrix3fv(U.uP2S, false, RD.colMajor(RD.P2S));
    const mkTex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    const lutTex = mkTex();

    const iccTex = gl.createTexture(); let iccId = null;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, iccTex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, 1, 1, 1, 0, gl.RGB, gl.FLOAT, new Float32Array(3));
    const lins = new Map();
    let fbo = null, fboTex = null, fboW = 0, fboH = 0, pKey = null;
    const g = {
      ok: true, gl, lost: false,

      setLin(key, w, h, h16, rect) {
        let L = lins.get(key);
        if (!L) { L = { tex: mkTex(), w, h }; lins.set(key, L); }
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, L.tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, h16);
        L.w = w; L.h = h; L.rect = rect || [0, 0, 1, 1];
        return !gl.getError();
      },
      has: (key) => lins.has(key),
      drop(key) { const L = lins.get(key); if (L) { gl.deleteTexture(L.tex); lins.delete(key); } },


      setParams(P) {
        const gk = P.key + '|' + P.wb.join(',') + '|' + P.M.join(',') + '|' + (P.iccId || '');
        if (gk === pKey) return;
        const t = RD.lutTexData(P);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, t.w, t.h, 0, gl.RGBA, gl.FLOAT, t.data);
        if (P.icc && iccId !== P.iccId) {
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, iccTex);
          gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, P.icc.G, P.icc.G, P.icc.G, 0, gl.RGB, gl.FLOAT, P.icc.dense);
          iccId = P.iccId;
        }
        gl.uniform1f(U.uIccOn, P.icc ? 1 : 0); gl.uniform1f(U.uDisp, P.disp ? 1 : 0); gl.uniform1f(U.uIdent, P.ident ? 1 : 0);
        if (P.icc) { gl.uniform1f(U.uIccN, P.icc.n); gl.uniform1f(U.uIccCmax, P.icc.cmax); gl.uniform1f(U.uIccG, P.icc.G); }
        gl.uniform3f(U.uWb, P.wb[0], P.wb[1], P.wb[2]);
        gl.uniformMatrix3fv(U.uM, false, RD.colMajor(P.MP));
        gl.uniform1f(U.uEv, P.ev); gl.uniform1f(U.uVg, P.vg); gl.uniform1f(U.uHdr, P.hdrOn ? 1 : 0); gl.uniform1f(U.uSat, P.sat);
        gl.uniform1f(U.uBri, P.briOn ? 1 : 0); gl.uniform1f(U.uCon, P.conOn ? 1 : 0); gl.uniform1f(U.uPro, P.pro ? 1 : 0); gl.uniform1f(U.uFast, P.fast ? 1 : 0);
        gl.uniform1f(U.uCeOn, P.ceOn ? 1 : 0); if (P.ceOn) gl.uniform4fv(U.uCe, P.ce.U);
        pKey = gk;
      },

      render(key, out) {
        const L = lins.get(key); if (!L) throw new Error('这块预览还没上传');
        if (!fbo || fboW !== L.w || fboH !== L.h) {
          if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteTexture(fboTex); }
          fboTex = mkTex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, L.w, L.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('帧缓冲建不起来');
          fboW = L.w; fboH = L.h;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, L.w, L.h);
        gl.uniform4f(U.uRect, L.rect[0], L.rect[1], L.rect[2], L.rect[3]); gl.uniform2f(U.uSize, L.w, L.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, L.tex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        out = out || new Uint8Array(L.w * L.h * 4);
        gl.readPixels(0, 0, L.w, L.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
        const e = gl.getError(); if (e) throw new Error('显卡出错 ' + e);
        return out;
      },
      dispose() { for (const k of [...lins.keys()]) g.drop(k); try { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (e) {} g.ok = false; },
    };
    if (canvas.addEventListener) canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); g.ok = false; g.lost = true; });
    return g;
  }
  root.RawGL = { create };
})(typeof self !== 'undefined' ? self : this);

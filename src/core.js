/* RouteReady data engine: dependency-free, local-only. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RouteReadyCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_ROWS = 50000;
  const BATCH_LIMIT = 500;
  const US_STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
  const PART_ALIASES = {city:['city','town','城市'],state:['state','province','州'],zip:['zip','zipcode','postalcode','postal','邮编']};
  const KEYS = ['name', 'address', 'latitude', 'longitude'];
  const ALIASES = {
    name: ['name','placename','locationname','location','title','label','customer','customername','storename','store','site','pointname','poi','名称','地点','店名','门店','客户名称','网点名称'],
    address: ['address','fulladdress','streetaddress','formattedaddress','locationaddress','street','siteaddress','address1','地址','详细地址','门店地址','客户地址'],
    latitude: ['latitude','lat','latdeg','latitudedeg','latitudedegrees','y','gpslat','纬度'],
    longitude: ['longitude','lon','lng','long','longitudedeg','longitudedegrees','x','gpslon','gpslng','经度']
  };
  const norm = s => String(s ?? '').trim().toLowerCase().replace(/[\s_\-.()（）\[\]]+/g,'');
  const text = v => v == null ? '' : String(v).trim();
  function uniqueHeaders(raw) {
    const used=new Set();
    return raw.map((v,i)=>{const base=text(v)||`Column ${i+1}`;let s=base,n=2;while(used.has(s))s=`${base} (${n++})`;used.add(s);return s;});
  }
  function detectDelimiter(s) {
    const counts={',':0,'\t':0,';':0,'|':0};let quoted=false;
    for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted&&s[i+1]==='"')i++;else quoted=!quoted;} else if(!quoted){if(c==='\r'||c==='\n')break;if(c in counts)counts[c]++;}}
    return Object.entries(counts).sort((a,b)=>b[1]-a[1])[0][0];
  }
  function parseDelimited(input, delimiter) {
    const s=String(input).replace(/^\uFEFF/,''); if(!s.trim())throw Error('This file is empty.');
    const d=delimiter||detectDelimiter(s), matrix=[];let row=[],field='',quoted=false,afterQuote=false;
    const pushField=()=>{row.push(field);field='';afterQuote=false;};
    const pushRow=()=>{pushField();if(row.some(v=>v!==''))matrix.push(row);row=[];if(matrix.length>MAX_ROWS+1)throw Error(`The file exceeds ${MAX_ROWS.toLocaleString()} rows.`);};
    for(let i=0;i<s.length;i++){
      const c=s[i];
      if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;afterQuote=true;}}else field+=c;continue;}
      if(c==='"'&&field===''&&!afterQuote){quoted=true;continue;}
      if(c===d){pushField();continue;}
      if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;pushRow();continue;}
      if(afterQuote&&(c===' '||c==='\t'))continue;
      field+=c;
    }
    if(quoted)throw Error('A quoted field was not closed. Please check the CSV file.');
    if(field!==''||row.length)pushRow();
    return fromMatrix(matrix);
  }
  function fromMatrix(matrix) {
    if(!matrix.length)throw Error('No records were found.');
    if(matrix.length-1>MAX_ROWS)throw Error(`The file exceeds ${MAX_ROWS.toLocaleString()} rows.`);
    let width=0;for(const r of matrix)width=Math.max(width,r.length);
    if(width>250)throw Error('This file has more than 250 columns.');
    const headers=uniqueHeaders(Array.from({length:width},(_,i)=>matrix[0][i]??''));
    const rows=matrix.slice(1).filter(r=>r.some(v=>text(v)!=='')).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??''])));
    if(!rows.length)throw Error('The file contains a header but no data rows.');
    return {headers, rows};
  }
  function fromObjects(records) {
    if(!records.length)throw Error('No point locations were found in this file.');
    if(records.length>MAX_ROWS)throw Error(`The file exceeds ${MAX_ROWS.toLocaleString()} rows.`);
    const headers=[...new Set(records.flatMap(r=>Object.keys(r)))];
    if(headers.length>250)throw Error('This file contains more than 250 fields.');
    const rows=records.map(r=>Object.fromEntries(headers.map(h=>[h,r[h]??''])));
    return {headers,rows};
  }
  function parseGeoJSON(value) {
    let obj;try {obj=typeof value==='string'?JSON.parse(value.replace(/^\uFEFF/,'')):value;} catch{throw Error('Invalid JSON. Please use a valid GeoJSON file.');}
    const records=[];let ignored=0;
    function add(geom,props={},id='',suffix='') {
      if(!geom)return void ignored++;
      if(geom.type==='Point'&&Array.isArray(geom.coordinates)&&geom.coordinates.length>=2){
        const clean={}; for(const [k,v] of Object.entries(props||{}))clean[k]=typeof v==='object'&&v!==null?JSON.stringify(v):v;
        const rec={...clean,name:clean.name??clean.Name??clean.title??id??'',address:clean.address??clean.Address??'',longitude:geom.coordinates[0],latitude:geom.coordinates[1]};
        if(suffix)rec.point_index=suffix;
        records.push(rec);
      } else if(geom.type==='MultiPoint'&&Array.isArray(geom.coordinates)){geom.coordinates.forEach((c,i)=>add({type:'Point',coordinates:c},props,id,i+1));}
      else if(geom.type==='GeometryCollection'&&Array.isArray(geom.geometries))geom.geometries.forEach(g=>add(g,props,id));
      else ignored++;
      if(records.length>MAX_ROWS)throw Error(`The file exceeds ${MAX_ROWS.toLocaleString()} rows.`);
    }
    if(obj?.type==='FeatureCollection'&&Array.isArray(obj.features))obj.features.forEach(f=>add(f.geometry,f.properties,f.id));
    else if(obj?.type==='Feature')add(obj.geometry,obj.properties,obj.id);
    else add(obj);
    if(!records.length)throw Error(ignored?`${ignored} non-point geometry item(s) were ignored. This tool imports Point and MultiPoint only.`:'No point locations were found in this file.');
    return {...fromObjects(records), ignored, notice:ignored?`${ignored} non-point geometry item(s) were ignored. Only Point and MultiPoint are imported.`:''};
  }
  function looksLikeUSAddress(value) {
    const source=String(value??'');
    if(/\b(?:USA|U\.S\.A\.|United States)\b/i.test(source))return true;
    if(/\b\d{5}(?:-\d{4})?\b/.test(source))return true;
    return (source.toUpperCase().match(/\b[A-Z]{2}\b/g)||[]).some(code=>US_STATES.has(code));
  }
  function detectAddressParts(headers) {
    const parts={};const used=new Set();
    for(const key of ['city','state','zip']){const header=headers.find(item=>PART_ALIASES[key].includes(norm(item))&&!used.has(item))||'';parts[key]=header;if(header)used.add(header);}
    return parts;
  }
  function geocodeCandidates(rows, parts={}) {
    const out=[];
    for(const row of rows){
      if(row.excluded||row.status!=='Missing')continue;
      const city=parts.city?text(row.raw[parts.city]):'';
      const state=parts.state?text(row.raw[parts.state]):'';
      const zip=parts.zip?text(row.raw[parts.zip]):'';
      const address=text(row.row.address);
      const combined=[address,city,state,zip].filter(Boolean).join(', ');
      if(!looksLikeUSAddress(combined)||(!address&&!(city&&state)))continue;
      out.push({id:row.index,address:address||[city,state,zip].filter(Boolean).join(', '),city,state,zip});
    }
    return out;
  }
  function detectMapping(headers) {
    const mapping={};const used=new Set();
    for(const k of KEYS){const aliases=ALIASES[k];let h=headers.find(h=>aliases.includes(norm(h))&&!used.has(h));if(!h)h=headers.find(h=>aliases.some(a=>a.length>3&&norm(h).endsWith(a))&&!used.has(h)); mapping[k]=h||'';if(h)used.add(h);}
    return mapping;
  }
  function parseCoordinate(v, kind) {
    const s=text(v);if(!s)return {kind:'missing',value:null};
    let raw=s.replace(/−/g,'-').replace(/\u00a0/g,' ').trim();let sign=1;
    const cardinal=raw.match(/([NSEW])\s*$/i);
    if(cardinal){const c=cardinal[1].toUpperCase();if((kind==='latitude'&&/[EW]/.test(c))||(kind==='longitude'&&/[NS]/.test(c)))return {kind:'invalid',value:null};sign=/[SW]/.test(c)?-1:1;raw=raw.slice(0,cardinal.index).trim();}
    let val;
    const dms=raw.match(/^([+-]?\d+(?:[.,]\d+)?)\s*[°º]\s*(?:(\d+(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d+(?:[.,]\d+)?)\s*["″”])?\s*$/);
    if(dms){const dd=Number(dms[1].replace(',','.')), mm=Number((dms[2]||'0').replace(',','.')), ss=Number((dms[3]||'0').replace(',','.'));if(mm>=60||ss>=60)return {kind:'invalid',value:null};val=(dd<0?-1:1)*(Math.abs(dd)+mm/60+ss/3600);}
    else {raw=raw.replace(/\s*[°º]$/,'');if(!/^[+-]?\d+(?:[.,]\d+)?$/.test(raw))return {kind:'invalid',value:null};val=Number(raw.replace(',','.'));}
    if(cardinal){if(val<0&&sign===1)return {kind:'invalid',value:null};val=Math.abs(val)*sign;}
    const max=kind==='latitude'?90:180;if(!Number.isFinite(val)||Math.abs(val)>max)return {kind:'range',value:null};
    return {kind:'valid',value:val};
  }
  function canonicalize(records,mapping,edits={},excluded=new Set(),notes={}) {
    const result=records.map((raw,i)=>{
      const original=Object.fromEntries(KEYS.map(k=>[k,text(raw[mapping[k]])]));
      const row={...original,...(edits[i]||{})};const lat=parseCoordinate(row.latitude,'latitude'),lon=parseCoordinate(row.longitude,'longitude');
      const issues=[];let severity=0;
      if(notes[i]){issues.push(String(notes[i]));severity=1;}
      if(lat.kind==='missing'||lon.kind==='missing'){issues.push('Missing coordinate');severity=2;}
      if(lat.kind==='invalid'||lon.kind==='invalid'){issues.push('Invalid coordinate format');severity=3;}
      if(lat.kind==='range'||lon.kind==='range'){issues.push('Coordinate out of range');severity=3;}
      const valid=lat.kind==='valid'&&lon.kind==='valid';
      if(!row.name&&!row.address){issues.push('Missing name or address');severity=Math.max(severity,1);}
      if(valid&&lat.value===0&&lon.value===0){issues.push('Check 0,0 coordinate');severity=Math.max(severity,1);}
      return {id:i+1,index:i,raw,row,latitude:lat.value,longitude:lon.value,valid,issues,severity,excluded:excluded.has(i)};
    });
    // Possible duplicates: exact normalized coordinate pair, or exact normalized address.
    const points=new Map(),addresses=new Map();
    for(const r of result){if(r.excluded)continue;if(r.valid){const p=`${r.latitude.toFixed(6)},${r.longitude.toFixed(6)}`;if(!points.has(p))points.set(p,[]);points.get(p).push(r);}const a=norm(r.row.address);if(a){if(!addresses.has(a))addresses.set(a,[]);addresses.get(a).push(r);}}
    for(const [groups,label] of [[points,'Possible duplicate coordinate'],[addresses,'Possible duplicate address']])for(const group of groups.values())if(group.length>1)for(const r of group){r.issues.push(label);r.severity=Math.max(r.severity,1);}
    for(const r of result){r.status=r.excluded?'Excluded':r.severity===3?'Invalid':r.severity===2?'Missing':r.severity===1?'Review':'Ready';}
    return result;
  }
  function summarize(rows) {
    const active=rows.filter(r=>!r.excluded);return {total:rows.length,active:active.length,ready:active.filter(r=>r.status==='Ready').length,review:active.filter(r=>r.status==='Review').length,missing:active.filter(r=>r.status==='Missing').length,invalid:active.filter(r=>r.status==='Invalid').length,excluded:rows.length-active.length,mappable:active.filter(r=>r.valid).length,duplicates:active.filter(r=>r.issues.some(i=>i.startsWith('Possible duplicate'))).length};
  }
  function stripControls(v){return String(v??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');}
  function sanitizeCSV(v) {let s=stripControls(v);if(/^\s*[=+\-@]/.test(s)&&!/^[-+]?\d+(?:\.\d+)?$/.test(s.trim()))s="'"+s;return /[",\r\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;}
  const csvLine=cells=>cells.map(sanitizeCSV).join(',');
  function exportRows(rows,format,options={}) {
    const include=rows.filter(r=>!r.excluded&&(options.includeInvalid||r.valid));
    if(format==='csv'){
      const h=['name','address','latitude','longitude'];if(options.includeIssues!==false)h.push('status','issues');
      const mapped=new Set(Object.values(options.mapping||{}).filter(Boolean));const extra=options.preserveFields?[...new Set(include.flatMap(r=>Object.keys(r.raw)))].filter(x=>!mapped.has(x)):[];
      const out=[csvLine([...h,...extra.map(x=>`original_${x}`)])];
      for(const r of include){const cells=[r.row.name,r.row.address,r.valid?r.latitude:r.row.latitude,r.valid?r.longitude:r.row.longitude];if(options.includeIssues!==false)cells.push(r.status,r.issues.join('; '));cells.push(...extra.map(k=>r.raw[k]??''));out.push(csvLine(cells));}
      return {content:'\uFEFF'+out.join('\r\n')+'\r\n',ext:'csv',mime:'text/csv;charset=utf-8',count:include.length};
    }
    const valid=include.filter(r=>r.valid);const props=r=>({name:r.row.name,address:r.row.address,...(options.includeIssues===false?{}:{status:r.status,issues:r.issues.join('; ')})});
    if(format==='geojson')return {content:JSON.stringify({type:'FeatureCollection',features:valid.map(r=>({type:'Feature',properties:props(r),geometry:{type:'Point',coordinates:[r.longitude,r.latitude]}}))},null,2),ext:'geojson',mime:'application/geo+json',count:valid.length};
    const xml=s=>stripControls(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    if(format==='kml')return {content:`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>RouteReady export</name>${valid.map(r=>`<Placemark><name>${xml(r.row.name||r.row.address||`Point ${r.id}`)}</name><description>${xml([r.row.address,...(options.includeIssues===false?[]:r.issues)].filter(Boolean).join('\n'))}</description><Point><coordinates>${r.longitude},${r.latitude},0</coordinates></Point></Placemark>`).join('')}</Document></kml>`,ext:'kml',mime:'application/vnd.google-earth.kml+xml',count:valid.length};
    if(format==='gpx')return {content:`<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="RouteReady" xmlns="http://www.topografix.com/GPX/1/1">${valid.map(r=>`<wpt lat="${r.latitude}" lon="${r.longitude}"><name>${xml(r.row.name||r.row.address||`Point ${r.id}`)}</name><desc>${xml([r.row.address,...(options.includeIssues===false?[]:r.issues)].filter(Boolean).join('\n'))}</desc></wpt>`).join('')}</gpx>`,ext:'gpx',mime:'application/gpx+xml',count:valid.length};
    if(format==='xlsx')return {content:buildXlsx(include,rows,options),ext:'xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',count:include.length,binary:true};
    throw Error('Unsupported export format.');
  }
  // Minimal ZIP reader only for XLSX workbooks. Files stay on-device; bounded entry size.
  async function unzipXlsx(buffer) {
    const data=new Uint8Array(buffer),view=new DataView(data.buffer,data.byteOffset,data.byteLength);let eocd=-1;
    for(let i=data.length-22;i>=Math.max(0,data.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}
    if(eocd<0)throw Error('Invalid XLSX ZIP archive.');const count=view.getUint16(eocd+10,true),off=view.getUint32(eocd+16,true);if(count>3000||off>=data.length)throw Error('Unsupported workbook archive.');
    const entries=new Map(),decoder=new TextDecoder();let pos=off;
    for(let i=0;i<count;i++){
      if(pos+46>data.length||view.getUint32(pos,true)!==0x02014b50)throw Error('Invalid workbook archive directory.');
      const method=view.getUint16(pos+10,true),packed=view.getUint32(pos+20,true),size=view.getUint32(pos+24,true),n=view.getUint16(pos+28,true),e=view.getUint16(pos+30,true),c=view.getUint16(pos+32,true),local=view.getUint32(pos+42,true);
      if(pos+46+n+e+c>data.length)throw Error('Invalid workbook archive.');const name=decoder.decode(data.subarray(pos+46,pos+46+n));entries.set(name,{method,packed,size,local});pos+=46+n+e+c;
    }
    async function get(name){const e=entries.get(name);if(!e)return null;if(e.size>35*1024*1024)throw Error('A workbook component is too large.');if(e.local+30>data.length||view.getUint32(e.local,true)!==0x04034b50)throw Error('Invalid workbook entry.');const start=e.local+30+view.getUint16(e.local+26,true)+view.getUint16(e.local+28,true);if(start+e.packed>data.length)throw Error('Truncated workbook entry.');const bytes=data.subarray(start,start+e.packed);if(e.method===0)return decoder.decode(bytes);if(e.method!==8)throw Error('Unsupported workbook compression.');if(typeof DecompressionStream==='undefined')throw Error('This browser cannot open XLSX. Please export to CSV or use a current Chrome/Edge browser.');
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>35*1024*1024||size>Math.max(e.size+65536,1))throw Error('Workbook component exceeds its declared size.');chunks.push(value);}}finally{reader.releaseLock();}const out=new Uint8Array(size);let k=0;for(const v of chunks){out.set(v,k);k+=v.length;}return decoder.decode(out);}
    return {get,entries};
  }
  function parseXML(s){let d;try{d=new DOMParser().parseFromString(String(s),'application/xml');}catch{throw Error('Invalid XML file.');}const root=d&&d.documentElement;if(!root||/parsererror/i.test(root.nodeName||''))throw Error('Invalid XML file.');if(typeof d.querySelector==='function'&&d.querySelector('parsererror'))throw Error('Invalid XML file.');return d;}
  function nodes(el,n){if(!el||typeof el.getElementsByTagName!=='function')return [];const viaNS=typeof el.getElementsByTagNameNS==='function'?Array.from(el.getElementsByTagNameNS('*',n)):[];if(viaNS.length)return viaNS;return Array.from(el.getElementsByTagName(n));}
  function firstText(el,n){return nodes(el,n)[0]?.textContent||'';}
  async function parseXlsx(buffer){
    const z=await unzipXlsx(buffer),wb=await z.get('xl/workbook.xml');if(!wb)throw Error('This is not an XLSX workbook.');const doc=parseXML(wb),sheet=nodes(doc,'sheet')[0];if(!sheet)throw Error('No worksheet found.');
    let sheetPath='xl/worksheets/sheet1.xml';const relId=sheet.getAttribute('r:id')||sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');const rel=await z.get('xl/_rels/workbook.xml.rels');if(rel){const match=nodes(parseXML(rel),'Relationship').find(e=>e.getAttribute('Id')===relId);if(match){const t=match.getAttribute('Target')||'';sheetPath=t.startsWith('/')?t.slice(1):'xl/'+t.replace(/^\.\//,'');}}
    const sr=await z.get('xl/sharedStrings.xml');const shared=sr?nodes(parseXML(sr),'si').map(x=>nodes(x,'t').map(n=>n.textContent).join('')):[];const sheetXml=await z.get(sheetPath);if(!sheetXml)throw Error('The first worksheet could not be read.');const ws=parseXML(sheetXml),matrix=[];
    for(const tr of nodes(ws,'row')){const row=[];for(const cell of nodes(tr,'c')){const ref=cell.getAttribute('r')||'';const letters=ref.match(/^[A-Z]+/i)?.[0]||'';let col=0;for(const l of letters.toUpperCase())col=col*26+l.charCodeAt(0)-64;col=Math.max(0,col-1);if(col>249)throw Error('Worksheet contains more than 250 columns.');const t=cell.getAttribute('t'),v=firstText(cell,'v');let val;if(t==='s')val=shared[Number(v)]??'';else if(t==='inlineStr'||nodes(cell,'is').length)val=nodes(cell,'t').map(n=>n.textContent||'').join('');else if(t==='b')val=v==='1'?'TRUE':'FALSE';else val=v;row[col]=val;}if(row.some(x=>text(x)!==''))matrix.push(row);if(matrix.length>MAX_ROWS+1)throw Error(`The worksheet exceeds ${MAX_ROWS.toLocaleString()} rows.`);}
    const sheetName=sheet.getAttribute('name')||'First sheet',sheetCount=nodes(doc,'sheet').length;
    return {...fromMatrix(matrix),sheetName,sheetCount,notice:sheetCount>1?`Only the first worksheet (${sheetName}) was imported. ${sheetCount-1} other worksheet(s) were left out.` :''};
  }
  function parseKML(s){const doc=parseXML(s),records=[];let ignored=0;for(const p of nodes(doc,'Placemark')){const points=nodes(p,'Point');if(!points.length){ignored++;continue;}for(const point of points){const coordinate=firstText(point,'coordinates').trim().split(/\s+/)[0]?.split(',');if(!coordinate||coordinate.length<2){ignored++;continue;}records.push({name:firstText(p,'name'),address:firstText(p,'address'),description:firstText(p,'description'),longitude:coordinate[0],latitude:coordinate[1]});if(records.length>MAX_ROWS)throw Error('File exceeds the row limit.');}}if(!records.length)throw Error(ignored?`${ignored} placemark(s) were skipped because they are not points. This tool imports KML Placemark points only.`:'No point locations were found in this file.');return {...fromObjects(records),ignored,notice:ignored?`${ignored} non-point placemark(s) were skipped. Only Placemark points are imported.` :''};}
  function parseGPX(s){const doc=parseXML(s),records=[];for(const p of nodes(doc,'wpt'))records.push({name:firstText(p,'name'),description:firstText(p,'desc'),latitude:p.getAttribute('lat')||'',longitude:p.getAttribute('lon')||''});const tracks=nodes(doc,'trk').length,routes=nodes(doc,'rte').length,ignored=tracks+routes;if(!records.length)throw Error(ignored?`Found ${tracks} track(s) and ${routes} route(s), but no waypoints. Only GPX waypoints are imported as points.`:'No waypoints were found in this file.');return {...fromObjects(records),ignored,notice:ignored?`${tracks} track(s) and ${routes} route(s) were not imported. Only waypoints are used.` :''};}
  function colName(n){let s='';while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26);}return s;}
  function xmlEscape(v){return stripControls(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
  function cellText(v){const s=stripControls(v);return s.length>32767?s.slice(0,32767):s;}
  function numText(n){const s=Number(n).toFixed(8).replace(/\.?0+$/,'');return s==='-0'?'0':s;}
  let CRC_TABLE;
  function crc32(bytes){if(!CRC_TABLE){CRC_TABLE=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;CRC_TABLE[n]=c>>>0;}}let c=0xffffffff;for(let i=0;i<bytes.length;i++)c=CRC_TABLE[(c^bytes[i])&0xff]^(c>>>8);return (c^0xffffffff)>>>0;}
  function zipStore(files){
    const enc=new TextEncoder();const locals=[];const central=[];let offset=0;
    for(const f of files){
      const name=enc.encode(f.name);const data=typeof f.data==='string'?enc.encode(f.data):f.data;const crc=crc32(data);
      const local=new Uint8Array(30+name.length);const dv=new DataView(local.buffer);
      dv.setUint32(0,0x04034b50,true);dv.setUint16(4,20,true);dv.setUint16(8,0,true);dv.setUint32(14,crc,true);dv.setUint32(18,data.length,true);dv.setUint32(22,data.length,true);dv.setUint16(26,name.length,true);local.set(name,30);
      locals.push(local,data);
      const cen=new Uint8Array(46+name.length);const cd=new DataView(cen.buffer);
      cd.setUint32(0,0x02014b50,true);cd.setUint16(4,20,true);cd.setUint16(6,20,true);cd.setUint16(10,0,true);cd.setUint32(16,crc,true);cd.setUint32(20,data.length,true);cd.setUint32(24,data.length,true);cd.setUint16(28,name.length,true);cd.setUint32(42,offset,true);cen.set(name,46);
      central.push(cen);offset+=local.length+data.length;
    }
    let cdSize=0;for(const part of central)cdSize+=part.length;
    const eocd=new Uint8Array(22);const ev=new DataView(eocd.buffer);
    ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);
    const out=new Uint8Array(offset+cdSize+22);let p=0;
    for(const part of locals){out.set(part,p);p+=part.length;}
    for(const part of central){out.set(part,p);p+=part.length;}
    out.set(eocd,p);return out;
  }
  function worksheetXml(matrix){
    const rows=matrix.map((row,i)=>{const r=i+1;const cells=row.map((cell,c)=>{if(!cell||cell.v==null||cell.v==='')return '';const ref=colName(c+1)+r;if(cell.t==='n')return `<c r="${ref}" s="1"><v>${cell.v}</v></c>`;return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(cell.v)}</t></is></c>`;}).join('');return `<row r="${r}">${cells}</row>`;}).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  }
  const XLSX_STYLES=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.########"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  function textCell(v){return {t:'s',v:cellText(v)};}
  function buildXlsx(include,allRows,options){
    const mapped=new Set(Object.values(options.mapping||{}).filter(Boolean));
    const extra=options.preserveFields?[...new Set(include.flatMap(r=>Object.keys(r.raw)))].filter(x=>!mapped.has(x)):[];
    const headers=['name','address','latitude','longitude'];
    if(options.includeIssues!==false)headers.push('status','issues');
    headers.push(...extra.map(x=>`original_${x}`));
    const matrix=[headers.map(textCell)];
    for(const r of include){
      const row=[textCell(r.row.name),textCell(r.row.address)];
      if(r.valid)row.push({t:'n',v:numText(r.latitude)},{t:'n',v:numText(r.longitude)});
      else row.push(textCell(r.row.latitude),textCell(r.row.longitude));
      if(options.includeIssues!==false)row.push(textCell(r.status),textCell(r.issues.join('; ')));
      for(const k of extra)row.push(textCell(r.raw[k]??''));
      matrix.push(row);
    }
    const withReport=options.includeIssues!==false;
    const files=[
      {name:'[Content_Types].xml',data:''},
      {name:'_rels/.rels',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
      {name:'xl/workbook.xml',data:''},
      {name:'xl/_rels/workbook.xml.rels',data:''},
      {name:'xl/styles.xml',data:XLSX_STYLES},
      {name:'xl/worksheets/sheet1.xml',data:worksheetXml(matrix)}
    ];
    if(withReport){
      const s=summarize(allRows);
      const report=[['Metric','Value'],['Rows in workspace',String(s.total)],['Rows in this export',String(include.length)],['Ready',String(s.ready)],['Needs review',String(s.review)],['Missing coordinates',String(s.missing)],['Invalid coordinates',String(s.invalid)],['Excluded and omitted',String(s.excluded)],['Possible duplicate rows',String(s.duplicates)],['Note','Excluded rows are omitted. The original upload is not modified.']];
      files.push({name:'xl/worksheets/sheet2.xml',data:worksheetXml(report.map(row=>row.map(textCell)))});
    }
    const sheets=withReport?`<sheet name="Locations" sheetId="1" r:id="rId1"/><sheet name="Validation report" sheetId="2" r:id="rId2"/>`:`<sheet name="Locations" sheetId="1" r:id="rId1"/>`;
    const rels=withReport?`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`:`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
    const overrides=[`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,`<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,withReport?`<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`:'',`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`].join('');
    files[0].data=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides}</Types>`;
    files[2].data=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
    files[3].data=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`;
    return zipStore(files);
  }
  return {MAX_ROWS,BATCH_LIMIT,KEYS,parseDelimited,fromMatrix,fromObjects,parseGeoJSON,detectMapping,detectAddressParts,looksLikeUSAddress,geocodeCandidates,parseCoordinate,canonicalize,summarize,exportRows,parseXlsx,parseKML,parseGPX};
});

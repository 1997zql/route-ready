const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DOMParser}=require('@xmldom/xmldom');
globalThis.DOMParser=DOMParser;
const C=require('../src/core.js');
const fs=require('fs');
const path=require('path');
test('CSV including BOM, quoted delimiters, line breaks and quote escaping',()=>{const p=C.parseDelimited('\uFEFFName,Address,Lat,Lon\r\n"North, branch","a\r\nb",40.5,-74.5\r\n"A ""special"" place",x,0,0');assert.equal(p.rows.length,2);assert.equal(p.rows[0].Name,'North, branch');assert.equal(p.rows[0].Address,'a\r\nb');assert.equal(p.rows[1].Name,'A "special" place');});
test('TSV delimits and duplicate headers are unique',()=>{const p=C.parseDelimited('Name\tLatitude\tLongitude\tName\nA\t1\t2\tB');assert.deepEqual(p.headers,['Name','Latitude','Longitude','Name (2)']);assert.equal(p.rows[0]['Name (2)'],'B');});
test('coordinate decimal, local decimal separators, cardinal and DMS',()=>{assert.equal(C.parseCoordinate('40.5','latitude').value,40.5);assert.equal(C.parseCoordinate('73,5 W','longitude').value,-73.5);assert.equal(C.parseCoordinate('40° 30\' 0" N','latitude').value,40.5);assert.equal(C.parseCoordinate('90.1','latitude').kind,'range');assert.equal(C.parseCoordinate('180.01','longitude').kind,'range');assert.equal(C.parseCoordinate('Nonsense','longitude').kind,'invalid');assert.equal(C.parseCoordinate('','latitude').kind,'missing');assert.equal(C.parseCoordinate('31 E','latitude').kind,'invalid');});
test('canonical aliases and expected sample categories',()=>{const p=C.parseDelimited(fs.readFileSync(path.join(__dirname,'../samples/sample-locations.csv'),'utf8'));const m=C.detectMapping(p.headers);assert.deepEqual(m,{name:'Location',address:'Address',latitude:'Latitude',longitude:'Longitude'});const rows=C.canonicalize(p.rows,m);assert.deepEqual(C.summarize(rows),{total:10,active:10,ready:6,review:2,missing:1,invalid:1,excluded:0,mappable:8,duplicates:2});});
test('edit missing coordinate, exclude duplicate and restore',()=>{const p=C.parseDelimited(fs.readFileSync(path.join(__dirname,'../samples/sample-locations.csv'),'utf8')),m=C.detectMapping(p.headers);const rows=C.canonicalize(p.rows,m,{4:{latitude:'40.7',longitude:'-74.02'}},new Set([3]));const s=C.summarize(rows);assert.equal(s.excluded,1);assert.equal(s.mappable,8);assert.equal(s.duplicates,0);assert.equal(s.ready,8);});
test('GeoJSON point import, unsupported geometry skipped, MultiPoint',()=>{const p=C.parseGeoJSON({type:'FeatureCollection',features:[{type:'Feature',properties:{name:'One',note:'x'},geometry:{type:'Point',coordinates:[-74,40]}},{type:'Feature',properties:{name:'Two'},geometry:{type:'MultiPoint',coordinates:[[1,2],[3,4]]}},{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[1,2],[3,4]]}}]});assert.equal(p.rows.length,3);assert.equal(p.ignored,1);assert.equal(p.rows[0].latitude,40);});
test('CSV protects formula-like text; preserves negative coordinates and extra fields',()=>{const p=C.parseDelimited('Name,Address,lat,lon,Other\n=1+1,Example,20,-110,keep'),m=C.detectMapping(p.headers);const r=C.exportRows(C.canonicalize(p.rows,m),'csv',{preserveFields:true,mapping:m});assert.equal(r.count,1);assert.match(r.content,/'=1\+1,Example,20,-110,Ready,,keep/);assert.match(r.content,/original_Other/);});
test('all four exports omit exclusions and non-point data; CSV can retain invalid records',()=>{const p=C.parseDelimited('name,lat,lon\nA & B,2,3\nMissing,,\nExclude,6,7'),m=C.detectMapping(p.headers);const rows=C.canonicalize(p.rows,m,{},new Set([2]));assert.equal(C.exportRows(rows,'csv',{includeInvalid:true}).count,2);assert.equal(C.exportRows(rows,'csv').count,1);const j=JSON.parse(C.exportRows(rows,'geojson').content);assert.equal(j.features.length,1);assert.deepEqual(j.features[0].geometry.coordinates,[3,2]);const k=C.exportRows(rows,'kml');assert.match(k.content,/A &amp; B/);assert.match(k.content,/3,2,0/);const g=C.exportRows(rows,'gpx');assert.match(g.content,/<wpt lat="2" lon="3">/);assert.equal(g.count,1);});
test('invalid quoted CSV and empty inputs fail visibly',()=>{assert.throws(()=>C.parseDelimited('name,lat\n"bad,30'));assert.throws(()=>C.parseDelimited('name,lat,lon'));assert.throws(()=>C.parseGeoJSON('{not json}'));});
test('US lookup candidates and a Census note stays in review',()=>{
  assert.equal(C.looksLikeUSAddress('500 River Road'),false);
  assert.equal(C.looksLikeUSAddress('4600 Silver Hill Rd, Washington, DC 20233'),true);
  const parsed=C.parseDelimited('name,address,city,state,zip,lat,lon\nHQ,4600 Silver Hill Rd,Washington,DC,20233,,\nShop,1 Queen Street,London,,SW1A 1AA,,\n');
  const mapping=C.detectMapping(parsed.headers),parts=C.detectAddressParts(parsed.headers);
  assert.equal(parts.state,'state');
  const candidates=C.geocodeCandidates(C.canonicalize(parsed.rows,mapping),parts);
  assert.equal(candidates.length,1);assert.equal(candidates[0].city,'Washington');assert.equal(candidates[0].zip,'20233');
  const reviewed=C.canonicalize(parsed.rows,mapping,{0:{latitude:'38.845985',longitude:'-76.927487'}},new Set(),{0:'Census match: 4600 SILVER HILL RD'});
  assert.equal(reviewed[0].status,'Review');assert.match(reviewed[0].issues.join(' '),/Census match/);assert.equal(reviewed[1].status,'Missing');
});
test('semicolon CSV, empty fields, Chinese aliases, and Takeout rows without coordinates',()=>{
  const semi=C.parseDelimited('Name;Address;Latitude;Longitude\n"A;B";Street;10.5;-20.25\n;;;\n');
  assert.equal(semi.rows.length,1);assert.equal(semi.rows[0].Name,'A;B');assert.equal(semi.rows[0].Longitude,'-20.25');
  const zh=C.parseDelimited('名称,地址,纬度,经度\n北京店,朝阳路 1 号,39.9,116.4');
  assert.deepEqual(C.detectMapping(zh.headers),{name:'名称',address:'地址',latitude:'纬度',longitude:'经度'});
  const takeout=C.parseDelimited('Title,Note,URL\nCafe,saved,http://example.test');
  const rows=C.canonicalize(takeout.rows,C.detectMapping(takeout.headers));
  assert.equal(rows[0].status,'Missing');assert.equal(rows[0].latitude,null);assert.equal(C.exportRows(rows,'geojson').count,0);
});
test('DMS, spaced duplicates, edit, and control characters',()=>{
  assert.equal(C.parseCoordinate('74°0\'21.6" W','longitude').value,-74.006);
  const p=C.parseDelimited('name,address,lat,lon\nA,100  Main Street,1,2\nB,100 main street,3,4\nC\u0001 & D,x,5,-6');
  const rows=C.canonicalize(p.rows,C.detectMapping(p.headers));
  assert.equal(rows[0].status,'Review');assert.equal(rows[1].status,'Review');
  const kml=C.exportRows(rows,'kml').content;
  assert.match(kml,/C &amp; D/);assert.equal(kml.includes('\u0001'),false);
  const edited=C.canonicalize(p.rows,C.detectMapping(p.headers),{0:{address:'Other'}});
  assert.equal(edited[0].issues.some(i=>i.includes('address')),false);
});
test('KML and GPX round-trip and skipped tracks or lines',()=>{
  const p=C.parseDelimited('name,lat,lon\nA & B,2,-3');
  const rows=C.canonicalize(p.rows,C.detectMapping(p.headers));
  const kml=C.parseKML(C.exportRows(rows,'kml').content);
  assert.equal(kml.rows.length,1);assert.equal(kml.rows[0].longitude,'-3');assert.equal(kml.rows[0].latitude,'2');
  const gpx=C.parseGPX(C.exportRows(rows,'gpx').content);
  assert.equal(gpx.rows[0].latitude,'2');assert.equal(gpx.rows[0].longitude,'-3');
  const mixed=C.parseGPX('<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="1" lon="2"><name>A</name></wpt><trk></trk><rte></rte></gpx>');
  assert.equal(mixed.rows.length,1);assert.match(mixed.notice,/track/i);
  assert.throws(()=>C.parseGPX('<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk></trk></gpx>'),/waypoint/i);
  assert.throws(()=>C.parseGeoJSON({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[]}}]}),/non-point/i);
  const sampleKml=C.parseKML(fs.readFileSync(path.join(__dirname,'../samples/sample-points.kml'),'utf8'));
  assert.equal(sampleKml.rows.length,2);assert.equal(sampleKml.ignored,1);assert.equal(sampleKml.rows[0].longitude,'-110.5');
});
test('XLSX sample, shared strings, and a real workbook export', async ()=>{
  const {spawnSync}=require('node:child_process');
  const os=require('os');
  const sample=await C.parseXlsx(fs.readFileSync(path.join(__dirname,'../samples/sample-locations.xlsx')));
  assert.equal(sample.rows.length,3);assert.equal(sample.sheetCount,2);assert.match(sample.notice,/first worksheet/i);
  assert.equal(sample.rows[0]['Store name'],'Test East');assert.equal(String(sample.rows[1].Longitude),'-110.6');
  const mapped=C.detectMapping(sample.headers);
  const sampleRows=C.canonicalize(sample.rows,mapped);
  assert.equal(C.summarize(sampleRows).invalid,1);assert.equal(C.summarize(sampleRows).ready,2);
  const made=path.join(os.tmpdir(),'rr-shared.xlsx');
  const pyMake=spawnSync('python3',['-c',`import openpyxl\nwb=openpyxl.Workbook()\nws=wb.active\nws.title='Places'\nws.append(['名称','地址','纬度','经度','备注'])\nws.append(['北京店','朝阳路 1 号',39.9,116.4,'备注'])\nws.append(['空坐标','某地',None,None,None])\nws.append(['=1+1','坏',99,-10,'<tag>'])\nwb.create_sheet('Notes')\nwb.save(${JSON.stringify(made)})\n`],{encoding:'utf8'});
  assert.equal(pyMake.status,0,pyMake.stderr);
  const shared=await C.parseXlsx(fs.readFileSync(made));
  assert.equal(shared.rows.length,3);assert.equal(shared.rows[0]['名称'],'北京店');assert.equal(shared.sheetCount,2);
  const zh=C.canonicalize(shared.rows,C.detectMapping(shared.headers));
  assert.equal(zh[0].status,'Ready');assert.equal(zh[1].status,'Missing');assert.equal(zh[2].status,'Invalid');
  const source=C.parseDelimited('Name,Address,lat,lon,Other\n北京 & =1+1,Example\u0001,20,-110.5,keep\nBad,Nowhere,95,1,x\nSkip,Hide,8,9,z');
  const m=C.detectMapping(source.headers);
  const rows=C.canonicalize(source.rows,m,{},new Set([2]));
  const out=C.exportRows(rows,'xlsx',{includeInvalid:true,preserveFields:true,includeIssues:true,mapping:m});
  assert.equal(out.count,2);assert.equal(out.content[0],0x50);assert.equal(out.content[1],0x4b);assert.equal(out.ext,'xlsx');
  const xlsxPath=path.join(os.tmpdir(),'rr-export.xlsx');
  fs.writeFileSync(xlsxPath,out.content);
  const pyRead=spawnSync('python3',['-c',`
import json,zipfile
import openpyxl
p=${JSON.stringify(xlsxPath)}
z=zipfile.ZipFile(p)
z.read('xl/worksheets/sheet1.xml')
wb=openpyxl.load_workbook(p)
assert wb.sheetnames==['Locations','Validation report'], wb.sheetnames
ws=wb['Locations']
assert [c.value for c in ws[1]][:6]==['name','address','latitude','longitude','status','issues']
assert ws['A2'].value=='北京 & =1+1'
assert ws['A2'].data_type!='f'
assert ws['C2'].value==20
assert ws['D2'].value==-110.5
assert ws['C2'].data_type=='n'
assert 'keep' in [c.value for c in ws[2]]
assert ws['A3'].value=='Bad'
assert all(c.value!='Skip' for row in ws.iter_rows(min_row=2,max_col=1) for c in row)
report=wb['Validation report']
assert report['B3'].value=='2'
print('ok')
`],{encoding:'utf8'});
  assert.equal(pyRead.status,0,(pyRead.stdout||'')+(pyRead.stderr||''));
  const again=await C.parseXlsx(fs.readFileSync(xlsxPath));
  assert.equal(again.rows.length,2);assert.equal(again.rows[0].name,'北京 & =1+1');assert.equal(Number(again.rows[0].longitude),-110.5);
});

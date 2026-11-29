import {createHash} from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GARMIN_DAY_CATEGORIES, GarminDayRepository, GarminDayResourcesRepository, LEGACY_ACCOUNT_ID } from '@sportos/db';
import { GarminLocalIngestService } from '../activities/garmin-local-ingest.service.js';
import { GarminDayService } from '@sportos/garmin-runtime';
const date='2026-03-29', hash='a'.repeat(64), account={id:LEGACY_ACCOUNT_ID,displayName:'Test',email:null};
function setup(enabled=true) {
  const query={select:vi.fn().mockReturnThis(),where:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),execute:vi.fn().mockResolvedValue([]),executeTakeFirst:vi.fn().mockResolvedValue(undefined)};
  const primary={withAccount:vi.fn(async (_owner: string,fn:(db:unknown)=>unknown) => fn({selectFrom:()=>query}))};
  const detail={withAccount:vi.fn(async (_owner: string,fn:(db:unknown)=>unknown) => fn({}))};
  const enrichment={localEnabled:vi.fn(()=>enabled),bridge:vi.fn()};
  const service=new GarminDayService(primary as never,detail as never,{} as never,enrichment as never);
  const rows=vi.spyOn(GarminDayRepository.prototype,'read').mockResolvedValue([]);
  const uncovered=vi.spyOn(GarminDayRepository.prototype,'hasUncoveredStravaActivities').mockResolvedValue(false);
  const publish=vi.spyOn(GarminDayRepository.prototype,'publish').mockResolvedValue(undefined);
  const retain=vi.spyOn(GarminDayResourcesRepository.prototype,'retain').mockResolvedValue(undefined);
  vi.spyOn(GarminDayResourcesRepository.prototype,'read').mockResolvedValue({payload_json:{}});
  vi.spyOn(GarminDayResourcesRepository.prototype,'retainedCategories').mockImplementation(async (_date, references) => new Set(references.keys()));
  return {service,primary,detail,enrichment,rows,publish,retain,uncovered};
}
const bundle=(changes: Record<string,unknown>={})=>({schema:'sportos.garmin-day.v1',date,categories:GARMIN_DAY_CATEGORIES.map(category=>({category,state:'unsupported',...changes}))});
describe('Garmin day workflow',()=>{
  afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
  it('keeps a fully populated current day provisional and requires all categories again after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const beforeEnd = new Date(2026, 2, 29, 23, 59), afterEnd = new Date(2026, 2, 30, 0, 5);
    vi.setSystemTime(beforeEnd);
    const { service, rows, enrichment } = setup();
    const retained = GARMIN_DAY_CATEGORIES.map(category => ({ category, state: 'available', source_hash: hash,
      projection_json: category === 'activities' ? { identities: [], complete: true } : { steps: 123 },
      attempt_json: { checkedAt: beforeEnd.toISOString() }, attempted_at: beforeEnd, retrieved_at: beforeEnd, availability: 'available' }));
    rows.mockResolvedValue(retained as never);
    expect(await service.read(account.id, date)).toMatchObject({ state: 'partial', completeness: 'in_progress' });
    vi.setSystemTime(afterEnd);
    expect(await service.read(account.id, date)).toMatchObject({ state: 'partial', completeness: 'refresh_required' });
    expect(enrichment.bridge).not.toHaveBeenCalled();
    enrichment.bridge.mockResolvedValue(bundle());
    await service.fetch(account, date, false);
    expect(enrichment.bridge).toHaveBeenCalledWith({ operation: 'day', date, categories: [...GARMIN_DAY_CATEGORIES] }, expect.any(AbortSignal));
    // A successful recheck can have the same immutable content/retrieval time.
    rows.mockResolvedValue(retained.map(row => ({ ...row, attempt_json: { checkedAt: afterEnd.toISOString() } })) as never);
    expect(await service.read(account.id, date)).toMatchObject({ state: 'current', completeness: 'complete' });
    expect((await service.fetch(account, date, false)).result).toBe('cached');
    expect(enrichment.bridge).toHaveBeenCalledTimes(1);
  });
  it('uses the start of the provider check when a fetch spans midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const started = new Date(2026, 2, 29, 23, 59);
    vi.setSystemTime(started);
    const { service, enrichment, publish } = setup();
    enrichment.bridge.mockImplementation(async () => {
      vi.setSystemTime(new Date(2026, 2, 30, 0, 5));
      return bundle();
    });
    await service.fetch(account, date, false);
    expect(publish).toHaveBeenCalledTimes(8);
    for (const [, input] of publish.mock.calls) expect(input.attemptedAt).toEqual(started);
  });
  it('GET is compact, owner-scoped, private and never calls the bridge/detail database',async()=>{
    const {service,primary,detail,enrichment,rows}=setup();
    rows.mockResolvedValue([{category:'summary',state:'available',source_hash:hash,projection_json:{steps:123},retrieved_at:new Date('2026-03-30'),attempted_at:new Date('2026-03-30'),availability:'available'}] as never);
    const result=await service.read(account.id,date);
    expect(result.categories[0]).toMatchObject({category:'summary',evidence:{steps:123}});
    for(const key of ['source_hash',hash,'owner_id','objectKey','path']) expect(JSON.stringify(result)).not.toContain(key);
    expect(primary.withAccount).toHaveBeenCalledWith(account.id,expect.any(Function)); expect(enrichment.bridge).not.toHaveBeenCalled();expect(detail.withAccount).not.toHaveBeenCalled();
  });
  it('returns cached completed data without login or redundant Garmin requests',async()=>{
    const {service,enrichment,rows}=setup(false);
    rows.mockResolvedValue(GARMIN_DAY_CATEGORIES.map(category=>({category,state:'unsupported',source_hash:null,projection_json:null,attempted_at:new Date()})) as never);
    expect((await service.fetch(account,date,false)).result).toBe('cached');expect(enrichment.bridge).not.toHaveBeenCalled();
  });
  it('shows retained walking coverage and requires explicit fetching for missing resources',async()=>{
    const {service,enrichment,rows}=setup(false);
    const retained=GARMIN_DAY_CATEGORIES.map(category=>({category,state:'unsupported',source_hash:null,projection_json:null,attempted_at:new Date()}));
    const walking={category:'activities',state:'available',source_hash:hash,projection_json:{identities:['native:1'],complete:true},attempt_json:{failures:[],excludedIdentities:['native:1']},attempted_at:new Date(),retrieved_at:new Date(),availability:'available'};
    rows.mockResolvedValue([...retained.filter(row=>row.category!=='activities'),walking] as never);
    const result=await service.read(account.id,date);
    expect(result.categories.find(row=>row.category==='activities')).toMatchObject({evidence:{count:1,complete:true,activities:[{ordinal:1,reconciliation:'staged',resourceState:'missing'}]}});
    expect(enrichment.bridge).not.toHaveBeenCalled();
    await expect(service.fetch(account,date,false)).rejects.toMatchObject({response:{code:'GARMIN_LOCAL_FETCH_DISABLED'}});
    expect(enrichment.bridge).not.toHaveBeenCalled();
  });
  it('reports later Strava coverage gaps on GET without downloads and rechecks discovery on ordinary Fetch', async()=>{
    const {service,enrichment,rows,uncovered,publish,detail}=setup();
    rows.mockResolvedValue(GARMIN_DAY_CATEGORIES.map(category=>({category,state:'available',source_hash:hash,
      projection_json:category==='activities'?{identities:['native:1'],complete:true}:{steps:123},
      attempted_at:new Date(),retrieved_at:new Date(),availability:'available'})) as never);
    uncovered.mockResolvedValue(true);
    vi.spyOn(GarminLocalIngestService.prototype,'cachedBundle').mockResolvedValue(true);
    const primary=(service as unknown as {primary:{withAccount:ReturnType<typeof vi.fn>}}).primary;
    const chain={select:()=>chain,where:()=>chain,limit:()=>chain,execute:async()=>[],executeTakeFirst:async()=>({current_hash:hash})};
    primary.withAccount.mockImplementation(async (_owner,fn)=>fn({selectFrom:()=>chain}));
    const read=await service.read(account.id,date);
    expect(read.state).toBe('partial');
    expect(detail.withAccount).not.toHaveBeenCalled();
    expect(read.categories.find(row=>row.category==='activities')?.evidence).toMatchObject({uncoveredStravaActivities:true});
    expect(enrichment.bridge).not.toHaveBeenCalled();
    enrichment.bridge.mockResolvedValue({schema:'sportos.garmin-day.v1',date,categories:[{category:'activities',state:'available',sourceHash:hash,byteSize:100}]});
    vi.spyOn(service,'localPayload').mockResolvedValue({items:[{activityId:1,startTimeLocal:`${date} 10:00:00`}],complete:true});
    await service.fetch(account,date,false);
    expect(enrichment.bridge).toHaveBeenCalledWith({operation:'day',date,categories:['activities']},expect.any(AbortSignal));
    expect(enrichment.bridge).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'activities',state:'available'}));
    expect(uncovered).toHaveBeenCalledWith(date,['native:1']);
  });
  it('disables new upstream requests when local helper policy forbids the account',async()=>{
    const {service,enrichment}=setup(false);
    await expect(service.fetch(account,date,false)).rejects.toMatchObject({response:{code:'GARMIN_LOCAL_FETCH_DISABLED'}});expect(enrichment.bridge).not.toHaveBeenCalled();
  });
  it('retains raw successful categories before compact publication, preserves failures and never recalculates',async()=>{
    const {service,enrichment,publish,retain}=setup();
    const input=bundle(); input.categories[0]={category:'summary',state:'available',sourceHash:hash,byteSize:100} as never;
    input.categories[2]={category:'sleep',state:'failed'}; enrichment.bridge.mockResolvedValue(input);
    vi.spyOn(service,'localPayload').mockResolvedValue({calendarDate:date,totalSteps:12345});
    await service.fetch(account,date,false);
    expect(retain).toHaveBeenCalledWith(date,'summary',hash,{calendarDate:date,totalSteps:12345});
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'summary',state:'available',version:expect.objectContaining({projection:expect.objectContaining({steps:12345})})}));
    expect(retain.mock.invocationCallOrder[0]).toBeLessThan(publish.mock.invocationCallOrder[0]!);
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'sleep',state:'failed'}));
    expect(enrichment.bridge).toHaveBeenCalledTimes(1);expect(publish).toHaveBeenCalledTimes(8);
  });
  it('retries only missing/failed categories and leaves successful coverage intact',async()=>{
    const {service,enrichment,rows}=setup();
    rows.mockResolvedValue(GARMIN_DAY_CATEGORIES.map(category=>({category,state:category==='sleep'?'failed':'unsupported',source_hash:null,attempted_at:new Date()})) as never);
    enrichment.bridge.mockResolvedValue({schema:'sportos.garmin-day.v1',date,categories:[{category:'sleep',state:'not_recorded',sourceHash:hash,byteSize:4}]});
    vi.spyOn(service,'localPayload').mockResolvedValue(null);
    await service.fetch(account,date,false);expect(enrichment.bridge).toHaveBeenCalledWith({operation:'day',date,categories:['sleep']},expect.any(AbortSignal));
  });
  it('retains multiple activities through existing reconciliation and reports one failed detail independently',async()=>{
    const {service,enrichment,publish}=setup();
    const input=bundle();input.categories[7]={category:'activities',state:'available',sourceHash:hash,byteSize:100} as never;
    enrichment.bridge.mockImplementation(async request=>request.operation==='day'?input:request.operation==='extract_many'?{items:request.providerActivityIds.map((id:string)=>({providerActivityId:id,result:{bundle:{snapshot:{providerActivityId:id}}}}))}:{bundle:{snapshot:{providerActivityId:request.providerActivityId}}});
    vi.spyOn(service,'localPayload').mockResolvedValue({items:[{activityId:123,startTimeLocal:`${date} 00:05:00`,activityType:{typeKey:'running'}},{activityId:456,startTimeLocal:`${date} 20:00:00`,activityType:{typeKey:'running'}}],complete:true});
    const chain={select:()=>chain,where:()=>chain,limit:()=>chain,execute:async()=>[],executeTakeFirst:async()=>null};
    (service as unknown as {primary:{withAccount:ReturnType<typeof vi.fn>}}).primary.withAccount.mockImplementation(async (_owner,fn)=>fn({selectFrom:()=>chain}));
    const ingest=vi.spyOn(GarminLocalIngestService.prototype,'retainBundle').mockImplementation(async input=>{if(input.bundle.snapshot.providerActivityId==='456')throw new Error('private');return {activityId:'canonical',status:'strong_unique'} as never;});
    await service.fetch(account,date,false);
    expect(ingest).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'activities',state:'failed',version:expect.objectContaining({projection:{identities:['native:123','native:456'],complete:true,workoutComplete:true}}),attempt:expect.objectContaining({autoRichIdentities:['native:123','native:456'],failures:[{identityKey:'native:456',state:'failed'}]})}));
  });
  it('day refresh skips walking and unlisted sports while retaining eligible runs and strength', async () => {
    const {service,enrichment,publish}=setup();
    const input=bundle();input.categories[7]={category:'activities',state:'available',sourceHash:hash,byteSize:100} as never;
    enrichment.bridge.mockImplementation(async request => request.operation==='day'?input:request.operation==='extract_many'?{items:request.providerActivityIds.map((id:string)=>({providerActivityId:id,result:{bundle:{snapshot:{providerActivityId:id}}}}))}:{bundle:{snapshot:{providerActivityId:request.providerActivityId}}});
    vi.spyOn(service,'localPayload').mockResolvedValue({items:[
      {activityId:1,startTimeLocal:`${date} 08:00:00`,activityType:{typeKey:'walking'}},
      {activityId:2,startTimeLocal:`${date} 09:00:00`,activityType:{typeKey:'running'}},
      {activityId:3,startTimeLocal:`${date} 10:00:00`,activityType:{typeKey:'strength_training'}},
      {activityId:4,startTimeLocal:`${date} 11:00:00`,activityType:{typeKey:'unknown'}},
    ],complete:true});
    const query={select:()=>query,where:()=>query,limit:()=>query,execute:async()=>[],executeTakeFirst:async()=>null};
    (service as unknown as {primary:{withAccount:ReturnType<typeof vi.fn>}}).primary.withAccount.mockImplementation(async (_owner,fn)=>fn({selectFrom:()=>query}));
    vi.spyOn(GarminLocalIngestService.prototype,'retainBundle').mockResolvedValue({activityId:null,status:'unmatched'} as never);
    await service.fetch(account,date,true);
    expect(enrichment.bridge).toHaveBeenCalledWith({operation:'extract_many',providerActivityIds:['2','3']},expect.any(AbortSignal));
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'activities',state:'available',
      attempt:expect.objectContaining({autoRichIdentities:['native:2','native:3']}),
      version:expect.objectContaining({projection:{identities:['native:1','native:2','native:3','native:4'],complete:true,workoutComplete:true}})}));
  });
  it('reuses complete rich FIT on a forced day check',async()=>{
    const {service,enrichment,rows}=setup();
    const input=bundle();input.categories[7]={category:'activities',state:'available',sourceHash:hash,byteSize:100} as never;
    enrichment.bridge.mockResolvedValue(input);
    vi.spyOn(service,'localPayload').mockResolvedValue({items:[
      {activityId:5,startTimeLocal:`${date} 09:00:00`,activityType:{typeKey:'lap_swimming'}},
    ],complete:true});
    const query={select:()=>query,where:()=>query,limit:()=>query,execute:async()=>[],executeTakeFirst:async()=>({identity_key:'native:5',current_hash:hash})};
    (service as unknown as {primary:{withAccount:ReturnType<typeof vi.fn>}}).primary.withAccount.mockImplementation(async (_owner,fn)=>fn({selectFrom:()=>query}));
    const discovery={activityId:5,startTimeLocal:`${date} 09:00:00`,activityType:{typeKey:'lap_swimming'}};
    rows.mockResolvedValue([{category:'activities',attempted_at:new Date(),attempt_json:{discoverySignatures:{'native:5':createHash('sha256').update(JSON.stringify(discovery)).digest('hex')}}}] as never);
    const cached=vi.spyOn(GarminLocalIngestService.prototype,'cachedBundle').mockResolvedValue(true);
    await service.fetch(account,date,true);
    expect(cached).toHaveBeenCalledWith('native:5',hash,account);
    expect(enrichment.bridge).toHaveBeenCalledTimes(1);
  });
  it('keeps on-demand discoveries visible and cached without requiring rich resources',async()=>{
    const {service,enrichment,rows,detail}=setup(false);
    rows.mockResolvedValue(GARMIN_DAY_CATEGORIES.map(category=>({category,state:category==='activities'?'available':'unsupported',
      source_hash:category==='activities'?hash:null,
      projection_json:category==='activities'?{identities:['native:1'],complete:true,workoutComplete:true}:null,
      attempt_json:category==='activities'?{autoRichIdentities:[],failures:[]}:null,
      attempted_at:new Date(),retrieved_at:new Date(),availability:'available'})) as never);
    const read=await service.read(account.id,date);
    expect(read.categories.find(c=>c.category==='activities')?.evidence).toMatchObject({activities:[{resourceState:'on_demand'}]});
    expect(detail.withAccount).not.toHaveBeenCalled();
    const cached=vi.spyOn(GarminLocalIngestService.prototype,'cachedBundle');
    expect((await service.fetch(account,date,false)).result).toBe('cached');
    expect(cached).not.toHaveBeenCalled();expect(enrichment.bridge).not.toHaveBeenCalled();
  });
  it('does not label on-demand activities as failed after a rich-download rate limit',async()=>{
    const {service,enrichment,publish}=setup();
    const input=bundle();input.categories[7]={category:'activities',state:'available',sourceHash:hash,byteSize:100} as never;
    enrichment.bridge.mockImplementation(async request=>{if(request.operation==='day')return input;throw new Error('GARMIN_RATE_LIMITED');});
    vi.spyOn(service,'localPayload').mockResolvedValue({items:['running','walking','lap_swimming','unknown'].map((typeKey,i)=>({
      activityId:i+1,startTimeLocal:`${date} 10:00:00`,activityType:{typeKey}})),complete:true});
    await service.fetch(account,date,true);
    expect(publish).toHaveBeenCalledWith(date,expect.objectContaining({category:'activities',attempt:expect.objectContaining({
      autoRichIdentities:['native:1','native:3'],excludedIdentities:['native:2'],
      failures:[{identityKey:'native:1',state:'rate_limited'},{identityKey:'native:3',state:'rate_limited'}],
    })}));
  });
  it('serializes repeated clicks and cancels helper work',async()=>{
    const {service,enrichment}=setup(); let resolve: (value:unknown)=>void=()=>{};
    enrichment.bridge.mockImplementation(()=>new Promise(r=>{resolve=r;}));
    const request=service.fetch(account,date,false);
    await vi.waitFor(()=>expect(enrichment.bridge).toHaveBeenCalled());
    await expect(service.fetch(account,date,false)).rejects.toMatchObject({response:{code:'GARMIN_FETCH_IN_PROGRESS'}});
    resolve(bundle());await request;
    const cancellation=new AbortController();cancellation.abort();
    await expect(service.fetch(account,date,false,cancellation.signal)).rejects.toMatchObject({response:{code:'GARMIN_FETCH_CANCELLED'}});
  });
});

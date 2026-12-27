import assert from "node:assert/strict";
import test from "node:test";
import {
  applyInvitationProgramDefault, editInvitationProgram, getProgramPresentation, hasInitializedInvitationProgram,
  invitationProgramDefault, invitationProgramTemplateKey, normalizeProgram, PROGRAM_DEFAULTS,
  restoreInvitationProgramState, selectInvitationProgramSample, toggleProgram, validateProgram,
} from "../lib/invitation-program.js";
import { mergeCompletedTemplateSamples, sampleContentToInvitation } from "../lib/completed-template-sample.js";

const makeSample=(title,iconId,style="card",displayMode="time")=>({
  enabled:true,title,style,displayMode,items:[
    { id:"1",title:title+" 시작",description:"안내 문구",time:"10:15",iconId },
    { id:"2",title:"마무리",description:"감사 인사",time:"11:00",iconId:"ribbon" },
  ],
});
const newInvitation=(eventKind,key="")=>({eventKind,completedTemplateKey:key,programDefaultTemplateKey:key,programInitialized:false,program:{...normalizeProgram(),style:"editorial"}});

test("wedding retains sixteen existing examples; five other kinds copy exact sample data",()=>{
  assert.equal(invitationProgramDefault("wedding",makeSample("무시","seminar-podium")).items.length,16);
  assert.deepEqual(invitationProgramDefault("wedding",null),toggleProgram({...normalizeProgram(),style:"editorial"},true,"wedding"));
  for(const kind of Object.keys(PROGRAM_DEFAULTS).filter(k=>k!=="wedding")){
    const individual=makeSample(kind,"kindergarten-stage-curtain","editorial","number");
    const common=makeSample("공통","birthday-party-hat");
    const chosen=selectInvitationProgramSample(individual,common);
    assert.deepEqual(chosen,individual);
    const invitation=applyInvitationProgramDefault(newInvitation(kind,"selected"),kind,"selected",chosen);
    assert.deepEqual(invitation.program,individual);
    assert.equal(validateProgram(invitation.program),"");
    assert.deepEqual(getProgramPresentation(invitation.program,kind).items,individual.items);
    assert.deepEqual(selectInvitationProgramSample(undefined,common),common);
    assert.deepEqual(selectInvitationProgramSample({...normalizeProgram(),title:"빈 샘플"},common),common);
    assert.equal(selectInvitationProgramSample(null,normalizeProgram()),null);
    assert.deepEqual(invitationProgramDefault(kind,null),{...normalizeProgram(),style:"editorial",enabled:true,title:PROGRAM_DEFAULTS[kind].title});
    // The administrator's sample context keeps its existing inheritance.
    assert.deepEqual(sampleContentToInvitation(mergeCompletedTemplateSamples({program:common},{}),kind).program,common);
    assert.deepEqual(sampleContentToInvitation(mergeCompletedTemplateSamples({program:common},{program:individual}),kind).program,individual);
  }
});

test("distinct gathering sample snapshots, first choice and current-template reset stay independent",()=>{
  const seminar=makeSample("설명회","seminar-name-badge","card","time");
  const kindergarten=makeSample("유치원 발표회","kindergarten-children-choir","editorial","number");
  const initial=newInvitation("gathering","reunion6");
  const changedBeforeActivation={...initial,completedTemplateKey:"reunion10"};
  assert.equal(invitationProgramTemplateKey(changedBeforeActivation),"reunion6");
  assert.equal(invitationProgramTemplateKey(changedBeforeActivation,true),"reunion10");
  const first=applyInvitationProgramDefault(changedBeforeActivation,"gathering","reunion6",seminar);
  assert.deepEqual(first.program,seminar);
  const second=applyInvitationProgramDefault(newInvitation("gathering","reunion10"),"gathering","reunion10",kindergarten);
  assert.deepEqual(second.program,kindergarten);
  const changed={...first,heroPresetId:"different",templateId:"different",completedTemplateKey:"reunion10"};
  assert.equal(applyInvitationProgramDefault(changed,"gathering","reunion10",kindergarten),changed);
  assert.equal(applyInvitationProgramDefault(changed,"gathering","reunion6",seminar,true),changed);
  const reset=applyInvitationProgramDefault(changed,"gathering","reunion10",kindergarten,true);
  assert.deepEqual(reset.program,kindergarten);
  const edited=editInvitationProgram(reset,{...reset.program,items:reset.program.items.slice(1)});
  assert.equal(edited.program.items.length,1);
  assert.equal(kindergarten.items.length,2);
  const direct={...newInvitation("gathering"),completedTemplateKey:"automatically-recovered"};
  assert.equal(invitationProgramTemplateKey(direct),"");
});

test("deleted items, OFF/ON, storage restoration, and older invitations do not regenerate defaults",()=>{
  const sample=makeSample("원본","seminar-podium");
  const first=applyInvitationProgramDefault(newInvitation("gathering","first"),"gathering","first",sample);
  const off=editInvitationProgram(first,{...first.program,enabled:false});
  const restored={...off,...restoreInvitationProgramState(JSON.parse(JSON.stringify(off)))};
  const on=editInvitationProgram(restored,{...restored.program,enabled:true});
  assert.deepEqual(on.program,first.program);
  const emptied=editInvitationProgram(on,{...on.program,title:"",items:[],enabled:false});
  const reloaded={...emptied,...restoreInvitationProgramState(JSON.parse(JSON.stringify(emptied)))};
  assert.equal(hasInitializedInvitationProgram(reloaded),true);
  assert.equal(applyInvitationProgramDefault(reloaded,"gathering","first",sample),reloaded);
  assert.deepEqual(editInvitationProgram(reloaded,{...reloaded.program,enabled:true}).program.items,[]);
  const previous={eventKind:"wedding",...restoreInvitationProgramState({program:normalizeProgram()})};
  assert.equal(hasInitializedInvitationProgram(previous),true);
  assert.equal(applyInvitationProgramDefault(previous,"wedding","",null),previous);
  const pending={...newInvitation("gathering","first"),...restoreInvitationProgramState(newInvitation("gathering","first"))};
  assert.equal(hasInitializedInvitationProgram(pending),false);
  assert.deepEqual(applyInvitationProgramDefault(pending,"gathering","first",sample).program,sample);
  const updatedSample=makeSample("관리자 수정","birthday-candy");
  assert.equal(applyInvitationProgramDefault(on,"gathering","first",updatedSample),on);
});


test("six program titles share defaults and retain custom or saved titles",()=>{
  const titles={wedding:"식순 안내",first_birthday:"잔치 순서",birthday:"파티 일정",milestone_birthday:"잔치 순서",gathering:"행사 일정",opening:"오픈 일정"};
  for(const [kind,title] of Object.entries(titles)){
    assert.equal(invitationProgramDefault(kind,null).title,title);
    assert.equal(getProgramPresentation(makeSample("","ribbon"),kind).title,title);
    assert.equal(getProgramPresentation(makeSample("  맞춤 제목  ","ribbon"),kind).title,"맞춤 제목");
    assert.equal(getProgramPresentation(makeSample("가".repeat(80),"ribbon"),kind).title.length,80);
    assert.equal(restoreInvitationProgramState({program:makeSample("기존 제목","ribbon")}).program.title,"기존 제목");
    if(kind!=="wedding"){
      assert.equal(invitationProgramDefault(kind,makeSample("","ribbon")).title,title);
      assert.equal(invitationProgramDefault(kind,makeSample("기존 샘플","ribbon")).title,"기존 샘플");
    }
  }
});

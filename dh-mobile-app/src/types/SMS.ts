
export type SMSInstantPayload = {
    username : string;
    password : string;
    account_no : string;
    send_id : string;
    language : number;
    sms_content : string;
    bulk_start_date : Date;
    bulk_end_date : Date;
    campaign_name : string;
    number_list : string | null;
    enableTax : number ; 
    callBackUrl : string | null;
}
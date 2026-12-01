import { NextResponse } from 'next/server';
import twilio from 'twilio';

const VoiceResponse = twilio.twiml.VoiceResponse;

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const to = formData.get('To') as string | null;
    const from = formData.get('From') as string | null;

    const twiml = new VoiceResponse();

    if (to) {
      // Outbound call from the browser
      const dial = twiml.dial({
        // Temporary: use your main Tessa number as Caller ID
        // Later each company will use their own purchased number
        callerId: process.env.TWILIO_CALLER_ID || process.env.TWILIO_PHONE_NUMBER,
      });
      dial.number(to);
    } else {
      // Inbound call fallback
      twiml.say(
        { voice: 'Polly.Joanna' },
        'Thank you for calling Tessa CRM. Please hold while we connect you.'
      );
    }

    return new NextResponse(twiml.toString(), {
      status: 200,
      headers: {
        'Content-Type': 'text/xml',
      },
    });
  } catch (err: any) {
    console.error('Tessa Voice webhook error:', err);

    const twiml = new VoiceResponse();
    twiml.say('We are sorry, an error occurred. Please try again later.');

    return new NextResponse(twiml.toString(), {
      status: 200,
      headers: {
        'Content-Type': 'text/xml',
      },
    });
  }
}